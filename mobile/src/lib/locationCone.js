const EARTH_RADIUS_M = 6371000;

const toRad = (deg) => (deg * Math.PI) / 180;
const toDeg = (rad) => (rad * 180) / Math.PI;

// Kuzeyden saat yönünde bearing ve metre mesafeyle yeni koordinat.
export const offsetCoordinate = (lat, lon, distanceMeters, bearingDeg) => {
  const d = Number(distanceMeters) / EARTH_RADIUS_M;
  const brng = toRad(bearingDeg);
  const lat1 = toRad(lat);
  const lon1 = toRad(lon);
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );
  return [toDeg(lat2), toDeg(lon2)];
};

// Harita yakınlığına göre koni yarıçapı (ekranda ~sabit görünür, min 28 m).
export const coneRadiusForDelta = (latitudeDelta) => {
  const delta = Number(latitudeDelta);
  if (!Number.isFinite(delta) || delta <= 0) return 32;
  return Math.max(28, Math.min(800, delta * 111000 * 0.045));
};

// Konum noktasından heading yönüne doğru ±spread açılı dilim (Polygon koordinatları).
export const buildHeadingCone = (lat, lon, headingDeg, radiusMeters, spread = 30, steps = 8) => {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
  const heading = Number.isFinite(headingDeg) ? headingDeg : 0;
  const points = [{ latitude: lat, longitude: lon }];
  for (let i = 0; i <= steps; i += 1) {
    const angle = heading - spread + (2 * spread * i) / steps;
    const [pLat, pLon] = offsetCoordinate(lat, lon, radiusMeters, angle);
    points.push({ latitude: pLat, longitude: pLon });
  }
  return points;
};
