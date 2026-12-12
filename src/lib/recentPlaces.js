const STORAGE_KEY = 'edirne_recent_places_v1';
const MAX_RECENT = 6;

const normalize = (place) =>
  `${(place.name || '').trim().toLocaleLowerCase('tr')}_${Number(place.lat).toFixed(5)}_${Number(place.lon).toFixed(5)}`;

export const loadRecentPlaces = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list)
      ? list.filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)).slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
};

export const addRecentPlace = (place) => {
  if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)) {
    return loadRecentPlaces();
  }

  const entry = {
    name: place.name || 'Seçilen konum',
    lat: place.lat,
    lon: place.lon
  };

  const current = loadRecentPlaces().filter((p) => normalize(p) !== normalize(entry));
  let next = [entry, ...current].slice(0, MAX_RECENT);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Depolama kapalıysa sessizce devam et.
  }

  return next;
};
