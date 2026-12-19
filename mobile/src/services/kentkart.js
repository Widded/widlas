// Kentkart canlı verisi: Vercel proxy'si (/api/kk) üzerinden.
// İmza sunucu tarafında üretilir; mobil tarafta WASM/DOM gerekmez.
const VERSION = 'Web_1.12.0_1.0_CHROME_kentkart.web.mkentkart';
const API_ORIGIN = (process.env.EXPO_PUBLIC_API_ORIGIN || '').replace(/\/$/, '');

const kkGet = async (path, params = {}) => {
  if (!API_ORIGIN) throw new Error('api-origin-missing');

  const query = new URLSearchParams({
    region: '013',
    lang: 'tr',
    authType: '4',
    version: VERSION,
    ...params
  }).toString();

  const res = await fetch(`${API_ORIGIN}/api/kk?path=${encodeURIComponent(path)}&${query}`, {
    cache: 'no-store'
  });
  if (!res.ok) throw new Error(`http-${res.status}`);
  const json = await res.json();

  if (json?.result && json.result.code !== 0) {
    const err = new Error(json.result.message || 'kentkart-error');
    err.code = json.result.code;
    throw err;
  }
  return json;
};

// Bir durağa yaklaşan otobüsler (timeDiff: dakika)
export const getNearestBus = async ({ stopId, lat, lng }) => {
  const json = await kkGet('web/nearest/bus', {
    accuracy: '0',
    lat: String(lat),
    lng: String(lng),
    busStopId: stopId ? String(stopId) : ''
  });
  return {
    stopInfo: json.stopInfo || null,
    busList: json.busList || [],
    routeList: json.routeList || []
  };
};

// Hattın bir yönündeki canlı otobüsler
export const getLineBuses = async ({ code, direction }) => {
  const json = await kkGet('web/pathInfo', {
    direction: String(direction),
    displayRouteCode: code,
    resultType: '010000'
  });
  const path = (json.pathList || [])[0] || {};
  return path.busList || [];
};
