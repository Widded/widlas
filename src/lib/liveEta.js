const EARTH_RADIUS_M = 6371000;
const BUS_SPEED_M_PER_MIN = 280; // otobüs için muhafazakâr ortalama hız (~16,8 km/sa)

const plateKey = (bus) => String(bus?.plateNumber || bus?.plate || '').trim();
const coord = (value) =>
  value === null || value === undefined || value === '' ? NaN : Number(value);

export const haversineMeters = (lat1, lon1, lat2, lon2) => {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const mergeOfficialEta = (lineBuses = [], nearestBuses = [], code, direction) => {
  const official = new Map();

  (nearestBuses || []).forEach((bus) => {
    if (String(bus?.displayRouteCode) !== String(code)) return;
    if (String(bus?.direction) !== String(direction)) return;
    const key = plateKey(bus);
    if (!key) return;
    official.set(key, bus);
  });

  return (lineBuses || []).map((bus) => {
    const nearest = official.get(plateKey(bus));
    const eta = Number(nearest?.timeDiff);
    const stops = Number(nearest?.stopDiff);
    return {
      ...bus,
      officialEta: Number.isFinite(eta) && eta > 0 ? eta : null,
      officialStopsLeft: Number.isFinite(stops) && stops > 0 ? stops : null
    };
  });
};

export const buildPathMetrics = (path) => {
  if (!Array.isArray(path) || path.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < path.length; i += 1) {
    const prev = path[i - 1];
    const next = path[i];
    if (![prev?.[0], prev?.[1], next?.[0], next?.[1]].every(Number.isFinite)) return null;
    cum[i] = cum[i - 1] + haversineMeters(prev[0], prev[1], next[0], next[1]);
  }
  return { cum, total: cum[cum.length - 1] };
};

// Noktayı güzergâh segmentlerine dik izdüşümle; `along` = başlangıçtan metre mesafe.
export const projectPointOnPath = (path, metrics, lat, lon) => {
  if (!Array.isArray(path) || path.length === 0) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const m = metrics || buildPathMetrics(path);
  if (!m) return null;

  const kx = Math.cos((lat * Math.PI) / 180) * 111320;
  const ky = 110540;
  let best = null;

  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i];
    const ax = (a[1] - lon) * kx;
    const ay = (a[0] - lat) * ky;
    const dx = (b[1] - lon) * kx - ax;
    const dy = (b[0] - lat) * ky - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = ax + t * dx;
    const y = ay + t * dy;
    const offset = Math.hypot(x, y);
    if (!best || offset < best.offset) {
      best = {
        offset,
        along: m.cum[i - 1] + t * (m.cum[i] - m.cum[i - 1])
      };
    }
  }
  return best;
};

// Verilen durak için yaklaşan otobüslerin durak varış dakikalarını hesaplar.
// Resmi nearest/bus süresi varsa o; yoksa güzergâh üzerindeki mesafeden tahmin kullanılır.
export const arrivalTimesForStop = ({
  buses = [],
  path,
  targetStop,
  stopCount = 20
}) => {
  if (!targetStop || !Number.isFinite(targetStop.lat) || !Number.isFinite(targetStop.lon)) {
    return [];
  }
  const metrics = buildPathMetrics(path);
  if (!metrics) return [];
  const stopProj = projectPointOnPath(path, metrics, targetStop.lat, targetStop.lon);
  if (!stopProj) return [];

  const spacing = Math.max(120, metrics.total / Math.max(1, stopCount - 1));
  const upcoming = [];

  buses.forEach((bus) => {
    const lat = coord(bus.lat);
    const lon = coord(bus.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const busProj = projectPointOnPath(path, metrics, lat, lon);
    if (!busProj) return;

    const remaining = stopProj.along - busProj.along;
    // Durağı 120 m'den fazla geçmiş otobüsler sonraki sefer sayılmaz.
    if (remaining < -120) return;

    const officialEta = Number(bus.officialEta);
    const officialStops = Number(bus.officialStopsLeft);
    const localEta = Math.max(1, Math.ceil(Math.max(60, remaining) / BUS_SPEED_M_PER_MIN));
    const localStops = Math.max(1, Math.round(Math.max(0, remaining) / spacing));

    upcoming.push({
      ...bus,
      lat,
      lon,
      eta: Number.isFinite(officialEta) && officialEta > 0 ? officialEta : localEta,
      stopsLeft:
        Number.isFinite(officialStops) && officialStops > 0 ? officialStops : localStops,
      remaining
    });
  });

  upcoming.sort((a, b) => a.eta - b.eta || a.remaining - b.remaining);
  return upcoming;
};
