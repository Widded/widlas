import { allStopsDB, etusLines } from './db.js';
import { buildPlatformData } from './platforms.js';
import { getLineColor } from '../lib/lineColors.js';

// Gidiş/dönüş platformları ayrılmış kopya (orijinal db değişmez).
const { lines: platformLines, stops: platformStops } = buildPlatformData(etusLines, allStopsDB);

// Haversine Formula (Mesafe hesaplama)
const getDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371; // km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c; // Mesafe km cinsinden
};

// Yakındaki tüm durakları bulur (maxRadiusKm çapında)
export const findNearbyStops = (stopsDB, lat, lon, maxRadiusKm = 0.8) => {
  const nearby = [];
  const db = stopsDB || platformStops;
  Object.values(db).forEach(stop => {
    if (stop.lat && stop.lon) {
      const distance = getDistance(lat, lon, stop.lat, stop.lon);
      if (distance <= maxRadiusKm) {
        nearby.push({ ...stop, distanceKm: distance });
      }
    }
  });
  return nearby.sort((a, b) => a.distanceKm - b.distanceKm);
};

// İki koordinat arası alternatifleri ile birlikte akıllı rota hesaplayan motor
export const calculateSmartRoute = async (fromLat, fromLon, toLat, toLon) => {
  if (!fromLat || !fromLon || !toLat || !toLon) return null;

  // Güzergah geometrisi: otobüsün gerçek izini (dir.path) durak sırasıyla hizala.
  // - Biniş/iniş duraklarının iz üzerindeki projeksiyonları bulunur
  // - Halka hatlar için çevre yolu da (wrap) dahil ederek MINIMUM yol dilimi seçilir
  // - Referans: uç duraklar izi 500m+, orta duraklar 600m+ ıssızsa patika bozuk
  //   sayılır: o yüzden durak koordinatları üzerinden çizilir.
  const geometryForStops = (dir, iFrom, iTo) => {
    const seqStops = dir.stopIds
      .slice(Math.min(iFrom, iTo), Math.max(iFrom, iTo) + 1)
      .map(id => platformStops[id])
      .filter(s => s?.lat && s?.lon);
    const seq = seqStops.map(s => [s.lat, s.lon]);
    if (!dir.path || dir.path.length < 2 || seq.length < 2) return seq;

    // İz yönü tüm hattın ilk/son durağına göre belirlenir; dilim uçlarına göre değil.
    const firstDirStop = platformStops[dir.stopIds[0]];
    const lastDirStop = platformStops[dir.stopIds[dir.stopIds.length - 1]];
    const forwardPath = !firstDirStop?.lat || !lastDirStop?.lat
      ? true
      : getDistance(firstDirStop.lat, firstDirStop.lon, dir.path[0][0], dir.path[0][1]) <=
        getDistance(lastDirStop.lat, lastDirStop.lon, dir.path[0][0], dir.path[0][1]);
    const path = forwardPath ? dir.path : [...dir.path].reverse();

    const candCache = new Map();
    const candidatesFor = (coord) => {
      const key = `${coord[0]},${coord[1]}`;
      if (candCache.has(key)) return candCache.get(key);
      const list = [];
      let nearest = { i: 0, d: Infinity };
      for (let i = 0; i < path.length; i++) {
        const d = getDistance(coord[0], coord[1], path[i][0], path[i][1]);
        if (d < nearest.d) nearest = { i, d };
        if (d < 0.15) list.push({ i, d });
      }
      if (!list.length) list.push(nearest);
      list.sort((a, b) => a.d - b.d || a.i - b.i);
      candCache.set(key, list);
      return list;
    };

    // Uç durakların iz üzerindeki en yakın geçişlerini seç; ara duraklar sırayla
    // eşleşmiyorsa veya dilim çok kısaysa durak koordinatlarına düş.
    const startC = candidatesFor(seq[0]);
    const endC = candidatesFor(seq[seq.length - 1]);
    const mids = seq.slice(1, -1);
    let best = null;
    const maxStart = Math.min(startC.length, 12);
    const maxEnd = Math.min(endC.length, 12);
    for (let si = 0; si < maxStart; si++) {
      const a = startC[si];
      for (let ei = 0; ei < maxEnd; ei++) {
        const b = endC[ei];
        if (b.i <= a.i) continue;
        let idx = a.i;
        let hits = 0;
        for (const mid of mids) {
          let found = -1;
          for (let j = idx; j <= b.i; j++) {
            if (getDistance(mid[0], mid[1], path[j][0], path[j][1]) < 0.3) {
              found = j;
              break;
            }
          }
          if (found >= 0) { hits += 1; idx = found; }
        }
        if (mids.length && hits / mids.length < 0.7) continue;
        const span = getDistance(path[a.i][0], path[a.i][1], path[b.i][0], path[b.i][1]);
        const score = a.d + b.d + 0.0001 * span;
        if (!best || score < best.score) best = { i1: a.i, i2: b.i, score };
        break;
      }
    }
    if (!best || (best.i2 - best.i1) < Math.max(4, Math.floor(path.length / 40))) return seq;
    return path.slice(best.i1, best.i2 + 1);
  };

  // Rota çizgisinin uçlarını gerçek biniş/iniş/aktarma durağına oturt.
  // Platform karşılıkları iz üzerinde ±20 m kayabildiği için çizgi durağa değmiyordu.
  const withStopEndpoints = (geometry, fromStop, toStop) => {
    const out = (geometry || []).map((p) => [p[0], p[1]]);
    const from = fromStop?.lat && fromStop?.lon ? [fromStop.lat, fromStop.lon] : null;
    const to = toStop?.lat && toStop?.lon ? [toStop.lat, toStop.lon] : null;

    if (from) {
      const first = out[0];
      if (!first || getDistance(from[0], from[1], first[0], first[1]) > 0.005) out.unshift(from);
    }
    if (to) {
      const last = out[out.length - 1];
      if (!last || getDistance(to[0], to[1], last[0], last[1]) > 0.005) out.push(to);
    }
    return out;
  };

  // Detaylı tarif için durak nesnesi (koordinatı olmayan duraklar da isimle listelenir)
  const toStopObj = (id) => {
    const s = platformStops[id];
    return s ? { id: s.id, name: s.name, lat: s.lat || null, lon: s.lon || null } : null;
  };

  // Toplam kuş uçuşu mesafe
  const totalDistKm = getDistance(fromLat, fromLon, toLat, toLon);

  // Arama çapı: 800m standart yürüme mesafesi, durak yoksa 1.2km'ye genişlet
  let startStops = findNearbyStops(platformStops, fromLat, fromLon, 0.85);
  if (startStops.length === 0) startStops = findNearbyStops(platformStops, fromLat, fromLon, 1.25);

  let endStops = findNearbyStops(platformStops, toLat, toLon, 0.85);
  if (endStops.length === 0) endStops = findNearbyStops(platformStops, toLat, toLon, 1.25);

  if (startStops.length === 0 || endStops.length === 0) return null;

  // Olası rotalar için Map (Her hat için sadece en hızlı olanı tutacağız)
  const directMap = new Map();

  for (const sStop of startStops) {
    for (const eStop of endStops) {
      if (sStop.id === eStop.id) continue;

      const sLines = sStop.routes || [];
      const eLines = eStop.routes || [];
      const commonRoutes = sLines.filter(r => eLines.includes(r));

      for (const code of commonRoutes) {
        const lineData = platformLines[code];
        if (!lineData) continue;

        // Hangi yönde A durağı B durağından önce geliyor? (Ring hatlar ve döngüler için tüm indeksleri tara)
        for (const dir of lineData.directions) {
          const indicesA = [];
          const indicesB = [];
          dir.stopIds.forEach((id, idx) => {
            if (id === sStop.id) indicesA.push(idx);
            if (id === eStop.id) indicesB.push(idx);
          });

          let bestIdxA = -1;
          let bestIdxB = -1;
          let minStopCount = Infinity;

          for (const iA of indicesA) {
            for (const iB of indicesB) {
              if (iA < iB && (iB - iA) < minStopCount) {
                bestIdxA = iA;
                bestIdxB = iB;
                minStopCount = iB - iA;
              }
            }
          }
          
          if (bestIdxA !== -1 && bestIdxB !== -1) {
            let stopCount = minStopCount;
            let passedStopIds = dir.stopIds.slice(bestIdxA + 1, bestIdxB);

            const estimatedBusTime = stopCount * 1.2; // Ortalama durak arası ve ışıklar
            // Şehir içi yürüme mesafesi kuş uçuşundan ortalama %40 daha uzundur.
            const walkStart = Math.ceil(sStop.distanceKm * 1.4 * 12); // km başı ~12 dk yürüme
            const walkEnd = Math.ceil(eStop.distanceKm * 1.4 * 12);
            const totalTime = walkStart + estimatedBusTime + walkEnd;

            const key = `D_${code}_${dir.headSign}`; // Hat ve yön bazında tekilleştir
            const existing = directMap.get(key);
            if (!existing || totalTime < existing.totalTime) {
              const passedStops = [];
              const passedStopCoords = [];
              passedStopIds.forEach(id => {
                const s = platformStops[id];
                if (s) {
                  passedStops.push(s.name);
                  if (s.lat && s.lon) passedStopCoords.push([s.lat, s.lon, s.name]);
                }
              });

              directMap.set(key, {
                id: `${code}_${sStop.id}_${eStop.id}`,
                name: code,
                description: `${dir.headSign} yönü, ${stopCount} durak`,
                color: getLineColor(code, lineData.color),
                busTimeMins: Math.ceil(estimatedBusTime),
                totalTime: Math.ceil(totalTime),
                startStop: sStop,
                endStop: eStop,
                routeGeometry: withStopEndpoints(geometryForStops(dir, bestIdxA, bestIdxB), sStop, eStop),
                walkDistanceStart: sStop.distanceKm,
                walkDistanceEnd: eStop.distanceKm,
                passedStops: passedStops,
                passedStopCoords: passedStopCoords,
                walkStartMins: walkStart,
                walkEndMins: walkEnd,
                transferWaitMins: 0,
                legs: [{
                  line: code,
                  color: getLineColor(code, lineData.color),
                  headSign: dir.headSign,
                  fromStop: toStopObj(sStop.id),
                  toStop: toStopObj(eStop.id),
                  stops: passedStopIds.map(toStopObj).filter(Boolean),
                  stopCount,
                  minutes: Math.ceil(estimatedBusTime)
                }]
              });
            }
          }
        }
      }
    }
  }

  // Map'i Array'e çevir
  const possibleRoutes = Array.from(directMap.values());

  // 1-TRANSFER ROTALARI (Aktarma)
  // Eğer doğrudan rota yoksa veya çeşitlilik olsun istiyorsak, 1 aktarmalı rotaları bulalım
  const transferMap = new Map();
  
  const linesToEnd = {}; 
  for (const eStop of endStops) {
    for (const lineCode of (eStop.routes || [])) {
      const lineData = platformLines[lineCode];
      if (!lineData) continue;
      lineData.directions.forEach((dir, dirIdx) => {
        dir.stopIds.forEach((id, idxB) => {
          if (id === eStop.id) {
            if (!linesToEnd[lineCode]) linesToEnd[lineCode] = [];
            linesToEnd[lineCode].push({ eStop, dirIdx, idxB, walkEnd: eStop.distanceKm });
          }
        });
      });
    }
  }

  // Transfer durakları için yakın durak arama önbelleği (O(n²) tekrarını önler)
  const stopList = Object.values(platformStops);
  const transferNeighborsCache = new Map();
  const getTransferNeighbors = (stop) => {
    if (transferNeighborsCache.has(stop.id)) {
      return transferNeighborsCache.get(stop.id);
    }
    const result = [stop];
    for (const s of stopList) {
      if (s.id !== stop.id && s.lat && s.lon && getDistance(stop.lat, stop.lon, s.lat, s.lon) <= 0.25) {
        result.push(s);
      }
    }
    transferNeighborsCache.set(stop.id, result);
    return result;
  };

  // Başlangıç duraklarından yola çık ve aktarma duraklarını kontrol et
  for (const sStop of startStops) {
    for (const line1Code of (sStop.routes || [])) {
      const line1Data = platformLines[line1Code];
      if (!line1Data) continue;

      line1Data.directions.forEach((dir1) => {
        const idxA = dir1.stopIds.indexOf(sStop.id);
        if (idxA === -1) return;

        // Bu hattın güzergahındaki sonraki durakları aktarma noktası olarak tara
        for (let tIdx = idxA + 1; tIdx < dir1.stopIds.length; tIdx++) {
          const tStopId = dir1.stopIds[tIdx];
          const tStop = platformStops[tStopId];
          if (!tStop) continue;

          const nearbyTransferStops = getTransferNeighbors(tStop);

          for (const actualTransferStop of nearbyTransferStops) {
            for (const line2Code of (actualTransferStop.routes || [])) {
              if (line1Code === line2Code) continue;

              // MANTIKSAL FİLTRE 1: Eğer aktarma yapacağımız 2. hat ZATEN başlangıç durağımızdan geçiyorsa,
              // gidip başka otobüsle onu ileride yakalamanın bir mantığı yoktur. Direkt baştan o hata binilmelidir.
              if (sStop.routes && sStop.routes.includes(line2Code)) continue;

              const endMatches = linesToEnd[line2Code];
              if (!endMatches) continue;

              // MANTIKSAL FİLTRE 2: Eğer bindiğimiz 1. hat ZATEN hedef durağa gidiyorsa,
              // ortalarda inip başka bir otobüse aktarma yapmanın mantığı yoktur.
              const goesDirect = endMatches.some(m => m.eStop.routes && m.eStop.routes.includes(line1Code));
              if (goesDirect) continue;

              for (const match of endMatches) {
                 const dir2 = platformLines[line2Code].directions[match.dirIdx];
                 const indicesT = [];
                 dir2.stopIds.forEach((id, i) => {
                   if (id === actualTransferStop.id) indicesT.push(i);
                 });

                 for (const idxT of indicesT) {
                   if (idxT < match.idxB) {
                     let leg2Stops = match.idxB - idxT;
                     let passedStopIds2 = dir2.stopIds.slice(idxT + 1, match.idxB);

                    const leg1Stops = tIdx - idxA;
                    const leg1Time = leg1Stops * 1.0;
                    const leg2Time = leg2Stops * 1.0;
                    
                    const transferWalkDist = getDistance(tStop.lat, tStop.lon, actualTransferStop.lat, actualTransferStop.lon);
                    const transferWalkTime = Math.ceil(transferWalkDist * 1.4 * 12);
                    const transferWaitTime = 10 + transferWalkTime;

                    const walkStart = Math.ceil(sStop.distanceKm * 1.4 * 12);
                    const walkEnd = Math.ceil(match.walkEnd * 1.4 * 12);
                    const totalTime = walkStart + leg1Time + transferWaitTime + leg2Time + walkEnd;

                    const key = `T_${line1Code}_${line2Code}_${dir1.headSign}_${dir2.headSign}`;
                    const existing = transferMap.get(key);
                    if (!existing || totalTime < existing.totalTime) {
                      const passedStops = [];
                      const passedStopCoords = [];
                      
                      // 1. bacak
                      dir1.stopIds.slice(idxA + 1, tIdx).forEach(id => {
                        const s = platformStops[id];
                        if (s) { passedStops.push(s.name); if (s.lat && s.lon) passedStopCoords.push([s.lat, s.lon, s.name]); }
                      });
                      
                      passedStops.push('>>>TRANSFER<<<');
                      
                      // 2. bacak
                      passedStopIds2.forEach(id => {
                        const s = platformStops[id];
                        if (s) { passedStops.push(s.name); if (s.lat && s.lon) passedStopCoords.push([s.lat, s.lon, s.name]); }
                      });

                      transferMap.set(key, {
                        id: `T_${line1Code}_${line2Code}_${sStop.id}_${match.eStop.id}`,
                        isTransfer: true,
                        name: `${line1Code} ➔ ${line2Code}`,
                        line1: line1Code,
                        line2: line2Code,
                        color: getLineColor(line1Code, line1Data.color),
                        color2: getLineColor(line2Code, platformLines[line2Code]?.color),
                        busTimeMins: Math.ceil(leg1Time + leg2Time + transferWaitTime),
                        totalTime: Math.ceil(totalTime),
                        startStop: sStop,
                        transferStop: actualTransferStop,
                        endStop: match.eStop,
                        routeGeometry: [], // fallback
                        routeGeometry1: withStopEndpoints(geometryForStops(dir1, idxA, tIdx), sStop, actualTransferStop),
                        routeGeometry2: withStopEndpoints(geometryForStops(dir2, idxT, match.idxB), actualTransferStop, match.eStop),
                        walkDistanceStart: sStop.distanceKm,
                        walkDistanceEnd: match.walkEnd,
                        transferWalkDistance: transferWalkDist,
                        passedStops: passedStops,
                        passedStopCoords: passedStopCoords,
                        walkStartMins: walkStart,
                        walkEndMins: walkEnd,
                        transferWaitMins: transferWaitTime,
                        legs: [
                          {
                            line: line1Code,
                            color: getLineColor(line1Code, line1Data.color),
                            headSign: dir1.headSign,
                            fromStop: toStopObj(sStop.id),
                            toStop: toStopObj(tStopId),
                            stops: dir1.stopIds.slice(idxA + 1, tIdx).map(toStopObj).filter(Boolean),
                            stopCount: leg1Stops,
                            minutes: Math.ceil(leg1Time)
                          },
                          {
                            line: line2Code,
                            color: getLineColor(line2Code, platformLines[line2Code]?.color),
                            headSign: dir2.headSign,
                            fromStop: toStopObj(actualTransferStop.id),
                            toStop: toStopObj(match.eStop.id),
                            stops: passedStopIds2.map(toStopObj).filter(Boolean),
                            stopCount: leg2Stops,
                            minutes: Math.ceil(leg2Time)
                          }
                        ]
                      });
                    }
                  }
               }
            }
            }
          }
        }
      });
    }
  }

  const transferRoutes = Array.from(transferMap.values());

  // Bütün rotaları birleştir
  const allRoutes = [...possibleRoutes, ...transferRoutes];

  // SADECE YÜRÜME ROTASI (Kullanıcı Otobüsle gideceğinden daha kısa sürede yürüyebiliyorsa ekle)
  // totalDistKm hesaplanmıştı. Yürüme süresi hesaplanır:
  const directWalkMins = Math.ceil(totalDistKm * 1.4 * 12);
  // Eğer 60 dakikadan (yaklaşık 4-5 km) kısaysa "Sadece Yürüme" rotası sunulabilir
  if (directWalkMins <= 60) {
    allRoutes.push({
      id: 'walk_only',
      name: 'Sadece Yürü',
      isWalkOnly: true,
      description: 'Otobüs kullanmadan doğrudan hedefe yürüme',
      color: '#64748B', // Yürüyüş rotası için nötr renk
      busTimeMins: 0,
      totalTime: directWalkMins,
      startStop: { name: 'Başlangıç Konumu', lat: fromLat, lon: fromLon },
      endStop: { name: 'Varış Konumu', lat: toLat, lon: toLon },
      routeGeometry: [], // Sadece başlangıç ve son var
      walkDistanceStart: totalDistKm,
      walkDistanceEnd: 0,
      passedStops: [],
      passedStopCoords: [],
      walkStartMins: directWalkMins,
      walkEndMins: 0,
      transferWaitMins: 0,
      legs: [] // Bacak yok
    });
  }

  if (allRoutes.length === 0) return null;

  // Toplam süreye (yürüme + otobüs + bekleme) göre en hızlıdan yavaşa sırala
  allRoutes.sort((a, b) => a.totalTime - b.totalTime);

  // Aynı hat kombinasyonunun en iyi varyasyonunu tut (aynı hattın onlarca
  // durak varyasyonu listeyi doldurmasın).
  const uniqueLines = [];
  const lineCodesSeen = new Set();

  for (const pr of allRoutes) {
    if (!lineCodesSeen.has(pr.name)) {
      uniqueLines.push(pr);
      lineCodesSeen.add(pr.name);
    }
  }

  // Tüm direkt hatları garanti et (2A/2B/5A gibi yavaş ama gerçek seçenekler
  // kesilmesin), üstüne en iyi aktarmaları ekle.
  const directs = uniqueLines.filter((r) => !r.isTransfer && !r.isWalkOnly);
  const transfers = uniqueLines.filter((r) => r.isTransfer);
  const walkOnly = uniqueLines.filter((r) => r.isWalkOnly);

  const topRoutes = [...directs, ...transfers.slice(0, 12)].sort((a, b) => a.totalTime - b.totalTime);
  topRoutes.push(...walkOnly);

  const bestRoute = uniqueLines[0];

  return {
    startStop: topRoutes[0].startStop,
    endStop: topRoutes[0].endStop,
    routes: topRoutes,
    walkDistanceStart: bestRoute.walkDistanceStart,
    walkDistanceEnd: bestRoute.walkDistanceEnd,
    busTimeMins: bestRoute.busTimeMins,
    totalTime: bestRoute.totalTime,
    routeGeometry: bestRoute.routeGeometry
  };
};
