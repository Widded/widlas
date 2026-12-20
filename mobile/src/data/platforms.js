// Gidiş/dönüş platformlarını ayırır.
//
// Kentkart'ın Edirne verisinde bazı duraklar iki yönde de aynı ID ve aynı
// koordinatla geliyor. Aynı isimli karşı platform (ör. "TOKİ Yaşam Merkezi 1"
// ve "2") ayrı bir durak olarak veritabanında duruyorsa, her yönü kendi
// platformuna bağlarız. Böylece rota ters çevrildiğinde karşı yönün durağı
// kullanılır ve haritada aynı noktaya iki yön çizilmez.

const EARTH_R = 6371000;

const distanceM = (a, b) => {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return EARTH_R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
};

const normalizeBaseName = (name) => String(name || '')
  .toLocaleLowerCase('tr')
  .replace(/\s+\d+\s*$/, '')
  .replace(/\s+/g, ' ')
  .trim();

// Yol, durak sırasıyla aynı yönde mi? (bazı hatlarda path ters geliyor)
const pathForward = (dir, stops) => {
  const ids = dir.stopIds || [];
  const path = dir.path || [];
  if (!ids.length || path.length < 2) return true;

  const first = stops[ids[0]];
  const last = stops[ids[ids.length - 1]];
  if (!first || !last || !Number.isFinite(first.lat) || !Number.isFinite(last.lat)) return true;

  const head = { lat: path[0][0], lon: path[0][1] };
  return distanceM(head, first) <= distanceM(head, last);
};

// Durağın yola göre sağ/sol tarafı ve yola uzaklığı.
// Sağ taraf (Türkiye'de durak tarafı) pozitif döner.
const pathSide = (dir, stop, stops) => {
  const path = dir.path || [];
  if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon) || path.length < 3) {
    return { score: 0, offset: Number.POSITIVE_INFINITY };
  }

  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  path.forEach((point, idx) => {
    const d = distanceM({ lat: point[0], lon: point[1] }, stop);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = idx;
    }
  });

  const i0 = Math.max(0, bestIdx - 1);
  const i1 = Math.min(path.length - 1, bestIdx + 1);
  const lat0 = path[bestIdx][0];
  const lon0 = path[bestIdx][1];
  const metersPerDegLat = 110540;
  const metersPerDegLon = 111320 * Math.cos((lat0 * Math.PI) / 180);

  const dx = (path[i1][1] - path[i0][1]) * metersPerDegLon;
  const dy = (path[i1][0] - path[i0][0]) * metersPerDegLat;
  const rx = (stop.lon - lon0) * metersPerDegLon;
  const ry = (stop.lat - lat0) * metersPerDegLat;

  const sign = pathForward(dir, stops) ? -1 : 1;
  return { score: (dx * ry - dy * rx) * sign, offset: bestDist };
};

const replaceStopInDirection = (dir, fromId, toId, code, stops) => {
  if (fromId === toId) return;
  dir.stopIds = (dir.stopIds || []).map((id) => (id === fromId ? toId : id));
  const stop = stops[toId];
  if (stop) {
    if (!Array.isArray(stop.routes)) stop.routes = [];
    if (!stop.routes.includes(code)) stop.routes.push(code);
  }
};

/**
 * Orijinal hat/durak verisinden platformları ayrılmış bir kopya üretir.
 * Orijinal objeler değiştirilmez.
 */
export function buildPlatformData(baseLines, baseStops) {
  const stops = {};
  Object.values(baseStops || {}).forEach((stop) => {
    stops[stop.id] = {
      ...stop,
      // Resmî sitede görünen 1/2 gibi platform eklerini kullan.
      name: stop.fullName || stop.name,
      routes: [...(stop.routes || [])]
    };
  });

  const lines = {};
  Object.values(baseLines || {}).forEach((line) => {
    lines[line.code] = {
      ...line,
      directions: (line.directions || []).map((dir) => ({
        ...dir,
        stopIds: [...(dir.stopIds || [])]
      }))
    };
  });

  // Kentkart iki yöne de aynı ID'yi veriyorsa aynı adlı yakın karşı platformu
  // (ör. "X 1" / "X 2") bulup her yön için yolun sağında kalanı seç.
  const groups = new Map();
  Object.values(stops).forEach((stop) => {
    const key = normalizeBaseName(stop.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(stop);
  });
  // Farklı adla kayıtlı karşı platform çiftleri (güney/kuzey yönü).
  for (const [a, b] of [[normalizeBaseName('Delta Park'), normalizeBaseName('Sabancı')]]) {
    const ga = groups.get(a);
    const gb = groups.get(b);
    if (ga && gb) {
      const merged = [...ga, ...gb];
      groups.set(a, merged);
      groups.set(b, merged);
    }
  }

  Object.values(lines).forEach((line) => {
    const dirs = line.directions || [];
    if (dirs.length < 2) return;

    const set0 = new Set(dirs[0].stopIds || []);
    const set1 = new Set(dirs[1].stopIds || []);
    const shared = [...set0].filter((id) => set1.has(id));

    for (const sharedId of shared) {
      const sharedStop = stops[sharedId];
      if (!sharedStop || !Number.isFinite(sharedStop.lat) || !Number.isFinite(sharedStop.lon)) continue;

      const baseName = normalizeBaseName(sharedStop.name);
      const siblings = (groups.get(baseName) || []).filter((c) => {
        if (c.id === sharedId) return false;
        if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) return false;
        return distanceM(sharedStop, c) <= 120;
      });
      if (!siblings.length) continue;

      for (const dir of dirs) {
        const ids = dir.stopIds || [];
        const curIdx = ids.indexOf(sharedId);
        if (curIdx < 0) continue;
        const curSide = pathSide(dir, sharedStop, stops);
        const sides = [sharedStop, ...siblings].map((c) => ({ stop: c, side: pathSide(dir, c, stops) }));
        const isEndpoint = curIdx === 0 || curIdx === ids.length - 1;
        let chosen = sharedStop;

        const positive = sides
          .filter((x) => x.side.score > 0 && x.side.offset <= 60)
          .sort((a, b) => b.side.score - a.side.score);

        if (isEndpoint) {
          if (curSide.offset > 5) {
            const bestSib = sides
              .filter((x) => x.stop.id !== sharedId && x.side.score > 0)
              .sort((a, b) => a.side.offset - b.side.offset)[0];
            if (bestSib && bestSib.side.offset < curSide.offset * 0.5) chosen = bestSib.stop;
          }
        } else if (positive.length) {
          chosen = positive[0].stop;
        } else {
          const closest = sides.slice().sort((a, b) => a.side.offset - b.side.offset)[0];
          if (closest && closest.side.offset + 2 < curSide.offset) chosen = closest.stop;
        }

        if (chosen.id === sharedId) continue;
        if (ids.includes(chosen.id)) continue;
        replaceStopInDirection(dir, sharedId, chosen.id, line.code, stops);
      }
    }
  });

  return { lines, stops };
}
