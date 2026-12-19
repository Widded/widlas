// Vercel serverless proxy: Kentkart canlı API'sine sunucu tarafından istek atar.
// Web imzayı (X-KK-*) tarayıcıda üretip gönderir; mobil imzasız gelir, burada
// Go/WASM imzalayıcı ile imzalanır.
import { signKentkartPath, HEADER_TAG } from './_kk/signer.js';

const ALLOWED_PATH = /^web\/[a-zA-Z0-9/_-]+$/;

const buildHeaders = async (req, routePath) => {
  const incoming = req.headers || {};
  const hasClientSignature =
    incoming['x-kk-credential'] && incoming['x-kk-date'] && incoming['x-kk-signature'];

  let credential = incoming['x-kk-credential'] || HEADER_TAG;
  let date = incoming['x-kk-date'] || '';
  let signature = incoming['x-kk-signature'] || '';

  if (!hasClientSignature) {
    const signed = await signKentkartPath(routePath);
    date = signed.date;
    signature = signed.signature;
  }

  return {
    'Content-Type': 'application/json',
    Origin: 'https://m.kentkart.com',
    Referer: 'https://m.kentkart.com/',
    'X-KK-Credential': credential,
    'X-KK-Date': date,
    'X-KK-Signature': signature
  };
};

const forward = async (routePath, searchParams, req) => {
  const params = new URLSearchParams(searchParams);
  params.delete('path');
  const target = `https://service.kentkart.com/rl1//${routePath}?${params.toString()}`;
  const upstream = await fetch(target, { headers: await buildHeaders(req, routePath) });
  const text = await upstream.text();
  return { status: upstream.status, text };
};

export default async function handler(req, res) {
  const url = new URL(req.url, 'https://local');
  const routePath = url.searchParams.get('path') || '';

  if (!ALLOWED_PATH.test(routePath)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'invalid path' }));
    return;
  }

  try {
    const { status, text } = await forward(routePath, url.searchParams, req);
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.end(text);
  } catch {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'upstream unavailable' }));
  }
}
