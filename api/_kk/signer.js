// Kentkart imzasını (X-KK-*) sunucu tarafında üretir.
// Web tarafı imzayı tarayıcıda üretmeye devam eder; mobil uygulama imzasız
// gelir, burada Go/WASM imzalayıcı ile imzalanır.
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const HEADER_TAG = 'JFpWyL1Bug';
export const HEADER_STAMP = '2gCw9Sp8CPUFUEW5GVwSNRXUmH7QUwWWtWFvMz3gQ5VaiEgCxF';
export const VERSION = 'Web_1.12.0_1.0_CHROME_kentkart.web.mkentkart';

const originalFetch = globalThis.fetch;
let initPromise = null;

const ensureInit = () => {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const win = globalThis;
    win.window = win;
    win.self = win;
    win.document = { domain: 'm.kentkart.com' };
    win.location = {
      href: 'https://m.kentkart.com/',
      origin: 'https://m.kentkart.com',
      protocol: 'https:'
    };

    const sigBytes = fs.readFileSync(path.join(HERE, 'signature.wasm'));
    const smsBytes = fs.readFileSync(path.join(HERE, 'smsDigest.wasm'));

    win.fetch = async (url, options) => {
      const u = String(url);
      if (u.includes('signature.wasm')) {
        return new Response(sigBytes, { headers: { 'Content-Type': 'application/wasm' } });
      }
      if (u.includes('smsDigest.wasm')) {
        return new Response(smsBytes, { headers: { 'Content-Type': 'application/wasm' } });
      }
      return originalFetch(url, options);
    };

    vm.runInThisContext(fs.readFileSync(path.join(HERE, 'kentkart-wasm.js'), 'utf8'));

    const started = Date.now();
    while (typeof win.createWasmSignature !== 'function') {
      if (Date.now() - started > 10000) throw new Error('signer-timeout');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  })();

  return initPromise;
};

export const signKentkartPath = async (routePath) => {
  await ensureInit();
  const payload = JSON.stringify([HEADER_TAG, HEADER_STAMP, VERSION, routePath]);
  const sig = globalThis.createWasmSignature(payload);
  return {
    date: sig.substring(0, 10),
    signature: sig.substring(10)
  };
};
