import AsyncStorage from '@react-native-async-storage/async-storage';

const SAVED_KEY = 'edirne_saved_places_v1';
const RECENT_KEY = 'edirne_recent_places_v1';
const MAX_RECENT = 6;

const normalize = (place) =>
  `${(place.name || '').trim().toLocaleLowerCase('tr')}_${Number(place.lat).toFixed(5)}_${Number(place.lon).toFixed(5)}`;

const isValid = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);

export const loadSavedPlaces = async () => {
  try {
    const raw = await AsyncStorage.getItem(SAVED_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(isValid) : [];
  } catch {
    return [];
  }
};

export const savePlace = async (place) => {
  const current = await loadSavedPlaces();
  if (!isValid(place)) return current;
  if (current.some((p) => normalize(p) === normalize(place))) return current;

  const entry = {
    id: `saved_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: place.name || 'Kaydedilen Konum',
    detail: place.detail || place.subtitle || '',
    lat: place.lat,
    lon: place.lon
  };
  const next = [entry, ...current].slice(0, 30);
  try {
    await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(next));
  } catch {
    // depolama kapalıysa sessizce devam et
  }
  return next;
};

export const removeSavedPlace = async (id) => {
  const current = await loadSavedPlaces();
  const next = current.filter((p) => p.id !== id);
  try {
    await AsyncStorage.setItem(SAVED_KEY, JSON.stringify(next));
  } catch {
    // depolama kapalıysa sessizce devam et
  }
  return next;
};

export const loadRecentPlaces = async () => {
  try {
    const raw = await AsyncStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(isValid).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
};

export const addRecentPlace = async (place) => {
  if (!isValid(place)) return loadRecentPlaces();

  const entry = {
    name: place.name || 'Seçilen konum',
    detail: place.detail || place.subtitle || '',
    lat: place.lat,
    lon: place.lon
  };

  const current = (await loadRecentPlaces()).filter((p) => normalize(p) !== normalize(entry));
  const next = [entry, ...current].slice(0, MAX_RECENT);
  try {
    await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // depolama kapalıysa sessizce devam et
  }
  return next;
};

export const clearRecentPlaces = async () => {
  try {
    await AsyncStorage.removeItem(RECENT_KEY);
  } catch {
    // depolama kapalıysa sessizce devam et
  }
  return [];
};
