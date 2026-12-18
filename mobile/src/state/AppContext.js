import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as Location from 'expo-location';
import * as Linking from 'expo-linking';

import { calculateSmartRoute } from '../data/routes';
import {
  loadSavedPlaces,
  savePlace,
  removeSavedPlace,
  loadRecentPlaces,
  addRecentPlace
} from '../lib/storage';

const AppContext = createContext(null);

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
};

export function AppProvider({ children }) {
  const [liveLocation, setLiveLocation] = useState(null);
  const [fromLocation, setFromLocation] = useState(null);
  const [toLocation, setToLocation] = useState(null);
  const [routes, setRoutes] = useState(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [savedPlaces, setSavedPlaces] = useState([]);
  const [recentPlaces, setRecentPlaces] = useState([]);
  const [toast, setToast] = useState(null);

  const toastTimer = useRef(null);
  const selectDestRef = useRef(null);

  const showToast = useCallback((message, duration = 2800) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), duration);
  }, []);

  const requestLocation = useCallback(async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Konum izni gerekli',
          'Yakınındaki durakları ve rotaları göstermek için konum iznine izin ver.'
        );
        return null;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced
      });
      const loc = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      setLiveLocation(loc);
      return loc;
    } catch {
      Alert.alert('Konum alınamadı', 'Lütfen tekrar dene.');
      return null;
    }
  }, []);

  // Açılış: kayıtlı veriler + izin varsa sessiz konum
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [saved, recent, perm] = await Promise.all([
        loadSavedPlaces(),
        loadRecentPlaces(),
        Location.getForegroundPermissionsAsync()
      ]);
      if (cancelled) return;
      setSavedPlaces(saved);
      setRecentPlaces(recent);
      if (perm.status === 'granted') {
        try {
          const pos = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced
          });
          if (!cancelled) {
            setLiveLocation({ lat: pos.coords.latitude, lon: pos.coords.longitude });
          }
        } catch {
          // sessizce geç
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const planRoute = useCallback(async (origin, dest) => {
    if (!origin?.lat || !dest?.lat) return;
    setLoadingRoute(true);
    try {
      // Ağır rota hesabı JS thread'ini bloklamadan önce yükleme göstergesi çizilsin.
      await new Promise((resolve) => setTimeout(resolve, 30));
      const result = await calculateSmartRoute(origin.lat, origin.lon, dest.lat, dest.lon);
      const list = result?.routes || (Array.isArray(result) ? result : []);
      if (!list.length) {
        setRoutes(null);
        showToast('Bu noktalar arasında uygun rota bulunamadı.');
        return;
      }
      setRoutes(list);
      setSelectedIdx(0);
      const updated = await addRecentPlace(dest);
      setRecentPlaces(updated);
    } catch {
      setRoutes(null);
      showToast('Rota hesaplanırken bir sorun oluştu.');
    } finally {
      setLoadingRoute(false);
    }
  }, [showToast]);

  const selectDestination = useCallback(
    async (place) => {
      setToLocation(place);
      setRoutes(null);
      setSelectedIdx(0);

      let origin = fromLocation;
      if (!origin) {
        let loc = liveLocation;
        if (!loc) loc = await requestLocation();
        if (!loc) return;
        origin = { name: 'Mevcut Konumum', lat: loc.lat, lon: loc.lon };
        setFromLocation(origin);
      }
      await planRoute(origin, place);
    },
    [fromLocation, liveLocation, requestLocation, planRoute]
  );
  selectDestRef.current = selectDestination;

  const selectOrigin = useCallback(
    async (place) => {
      setFromLocation(place);
      if (toLocation?.lat) {
        await planRoute(place, toLocation);
      }
    },
    [toLocation, planRoute]
  );

  const setOriginToMyLocation = useCallback(async () => {
    const loc = liveLocation || (await requestLocation());
    if (!loc) return;
    const place = { name: 'Mevcut Konumum', lat: loc.lat, lon: loc.lon };
    setFromLocation(place);
    if (toLocation?.lat) await planRoute(place, toLocation);
  }, [liveLocation, requestLocation, toLocation, planRoute]);

  const swapLocations = useCallback(async () => {
    if (!fromLocation?.lat || !toLocation?.lat) return;
    const nextFrom = { ...toLocation };
    const nextTo = { ...fromLocation };
    setFromLocation(nextFrom);
    setToLocation(nextTo);
    await planRoute(nextFrom, nextTo);
  }, [fromLocation, toLocation, planRoute]);

  const clearRoute = useCallback(() => {
    setRoutes(null);
    setSelectedIdx(0);
    setToLocation(null);
  }, []);

  const saveDestination = useCallback(async () => {
    if (!toLocation?.lat) {
      showToast('Kaydetmek için önce bir hedef seç.');
      return;
    }
    const next = await savePlace(toLocation);
    setSavedPlaces(next);
    showToast('Hedef kaydedildi.');
  }, [toLocation, showToast]);

  const removeSaved = useCallback(async (id) => {
    const next = await removeSavedPlace(id);
    setSavedPlaces(next);
  }, []);

  // Paylaşılan link ile açılma (?to=lat,lon&tn=Ad)
  useEffect(() => {
    const handleUrl = (url) => {
      if (!url) return;
      try {
        const { queryParams } = Linking.parse(url);
        const raw = queryParams?.to;
        if (!raw) return;
        const [lat, lon] = String(raw).split(',').map(Number);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return;
        selectDestRef.current?.({
          name: queryParams?.tn ? String(queryParams.tn) : 'Paylaşılan konum',
          lat,
          lon
        });
      } catch {
        // geçersiz link
      }
    };

    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => handleUrl(event.url));
    return () => sub.remove();
  }, []);

  const value = useMemo(() => ({
    liveLocation,
    setLiveLocation,
    fromLocation,
    toLocation,
    routes,
    selectedIdx,
    loadingRoute,
    savedPlaces,
    recentPlaces,
    toast,
    showToast,
    requestLocation,
    selectDestination,
    selectOrigin,
    setOriginToMyLocation,
    swapLocations,
    clearRoute,
    saveDestination,
    removeSaved,
    setSelectedIdx,
    planRoute,
    setRoutes,
    setToLocation
  }), [
    liveLocation,
    fromLocation,
    toLocation,
    routes,
    selectedIdx,
    loadingRoute,
    savedPlaces,
    recentPlaces,
    toast,
    showToast,
    requestLocation,
    selectDestination,
    selectOrigin,
    setOriginToMyLocation,
    swapLocations,
    clearRoute,
    saveDestination,
    removeSaved,
    planRoute
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
