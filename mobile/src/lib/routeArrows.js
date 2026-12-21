import { haversineMeters } from './liveEta';

const getBearing = (lat1, lon1, lat2, lon2) => {
  const dLat1 = (lat1 * Math.PI) / 180;
  const dLat2 = (lat2 * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(dLat2);
  const x =
    Math.cos(dLat1) * Math.sin(dLat2) - Math.sin(dLat1) * Math.cos(dLat2) * Math.cos(dLon);
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
};

// Rota çizgisi üzerine seyrek yön okları yerleştirir; kalabalık olmasın diye
// hem üst sınır hem minimum aralık var.
export const buildDirectionArrows = (path, { maxArrows = 10, minSpacingM = 420 } = {}) => {
  if (!Array.isArray(path) || path.length < 2) return [];
  const cumulative = [0];
  for (let i = 1; i < path.length; i += 1) {
    const [lat1, lon1] = path[i - 1];
    const [lat2, lon2] = path[i];
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return [];
    cumulative.push(cumulative[i - 1] + haversineMeters(lat1, lon1, lat2, lon2));
  }
  const total = cumulative[cumulative.length - 1];
  if (total < 120) return [];
  const count = Math.min(maxArrows, Math.max(1, Math.floor(total / minSpacingM)));
  const spacing = total / (count + 1);
  const arrows = [];
  for (let i = 1; i <= count; i += 1) {
    const target = spacing * i;
    let segment = 1;
    while (segment < cumulative.length && cumulative[segment] < target) segment += 1;
    if (segment >= path.length) break;
    const segmentLength = Math.max(1, cumulative[segment] - cumulative[segment - 1]);
    const t = (target - cumulative[segment - 1]) / segmentLength;
    const [lat1, lon1] = path[segment - 1];
    const [lat2, lon2] = path[segment];
    arrows.push({
      lat: lat1 + (lat2 - lat1) * t,
      lon: lon1 + (lon2 - lon1) * t,
      bearing: getBearing(lat1, lon1, lat2, lon2)
    });
  }
  return arrows;
};
