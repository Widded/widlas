import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Linking as RNLinking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import * as Linking from 'expo-linking';
import { MapPin } from 'lucide-react-native';

import { calculateSmartRoute } from '../data/routes';
import {
  loadSavedPlaces,
  savePlace,
  removeSavedPlace,
  loadRecentPlaces,
  addRecentPlace,
  clearRecentPlaces
} from '../lib/storage';
import { colors, radius } from '../theme';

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
  const [noRoutes, setNoRoutes] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [savedPlaces, setSavedPlaces] = useState([]);
  const [recentPlaces, setRecentPlaces] = useState([]);
  const [toast, setToast] = useState(null);
  const [primerVisible, setPrimerVisible] = useState(false);

  const toastTimer = useRef(null);
  const selectDestRef = useRef(null);
  const primerResolveRef = useRef(null);
  const watchSubRef = useRef(null);
  const watchStartingRef = useRef(false);
  const unmountedRef = useRef(false);

  const showToast = useCallback((message, duration = 2800) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), duration);
  }, []);

  const askLocationPrimer = useCallback(
    () =>
      new Promise((resolve) => {
        primerResolveRef.current = resolve;
        setPrimerVisible(true);
      }),
    []
  );

  const finishLocationPrimer = useCallback((allowed) => {
    setPrimerVisible(false);
    const resolve = primerResolveRef.current;
    primerResolveRef.current = null;
    resolve?.(allowed);
  }, []);

  const openSettingsAlert = useCallback(() => {
    Alert.alert(
      'Konum izni kapalı',
      'Yakınındaki durakları ve canlı ETA’yı görmek için Ayarlar’dan konum iznini açabilirsin.',
      [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Ayarları Aç', onPress: () => RNLinking.openSettings() }
      ]
    );
  }, []);

  // İzin verilmişse konum her zaman takip edilir (uygulama açılışı, izin sonrası, Ayarlar'dan dönüş).
  const startLocationWatch = useCallback(async () => {
    if (watchSubRef.current || watchStartingRef.current) return;
    watchStartingRef.current = true;
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 4000, distanceInterval: 8 },
        (loc) => {
          setLiveLocation({ lat: loc.coords.latitude, lon: loc.coords.longitude });
        }
      );
      if (unmountedRef.current || watchSubRef.current) sub.remove();
      else watchSubRef.current = sub;
    } catch {
      // konum alınamadıysa sessizce geç
    } finally {
      watchStartingRef.current = false;
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    startLocationWatch();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') startLocationWatch();
    });
    return () => {
      unmountedRef.current = true;
      sub.remove();
      watchSubRef.current?.remove();
      watchSubRef.current = null;
    };
  }, [startLocationWatch]);

  // Sistem izni pat diye çıkmasın: önce açıklama, sonra izin.
  // Reddedilmiş ve tekrar sorulamıyorsa Ayarlar'a yönlendir.
  const ensureLocationPermission = useCallback(async () => {
    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status === 'granted') {
      startLocationWatch();
      return true;
    }

    if (perm.status === 'undetermined' || perm.canAskAgain) {
      const proceed = await askLocationPrimer();
      if (!proceed) return false;
      perm = await Location.requestForegroundPermissionsAsync();
    }

    if (perm.status === 'granted') {
      startLocationWatch();
      return true;
    }

    if (!perm.canAskAgain) {
      openSettingsAlert();
    } else {
      Alert.alert('Konum izni verilmedi', 'Bu özellik için konum iznine ihtiyaç var.');
    }
    return false;
  }, [askLocationPrimer, openSettingsAlert, startLocationWatch]);

  const requestLocation = useCallback(async () => {
    try {
      const allowed = await ensureLocationPermission();
      if (!allowed) return null;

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
  }, [ensureLocationPermission]);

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
    setNoRoutes(false);
    try {
      // Ağır rota hesabı JS thread'ini bloklamadan önce yükleme göstergesi çizilsin.
      await new Promise((resolve) => setTimeout(resolve, 30));
      const result = await calculateSmartRoute(origin.lat, origin.lon, dest.lat, dest.lon);
      const list = result?.routes || (Array.isArray(result) ? result : []);
      if (!list.length) {
        setRoutes(null);
        setNoRoutes(true);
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
      setNoRoutes(false);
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
      setNoRoutes(false);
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
    setNoRoutes(false);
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

  const clearRecent = useCallback(async () => {
    const next = await clearRecentPlaces();
    setRecentPlaces(next);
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
    noRoutes,
    selectedIdx,
    loadingRoute,
    savedPlaces,
    recentPlaces,
    toast,
    showToast,
    requestLocation,
    ensureLocationPermission,
    selectDestination,
    selectOrigin,
    setOriginToMyLocation,
    swapLocations,
    clearRoute,
    saveDestination,
    removeSaved,
    clearRecent,
    setSelectedIdx,
    planRoute,
    setRoutes,
    setToLocation
  }), [
    liveLocation,
    fromLocation,
    toLocation,
    routes,
    noRoutes,
    selectedIdx,
    loadingRoute,
    savedPlaces,
    recentPlaces,
    toast,
    showToast,
    requestLocation,
    ensureLocationPermission,
    selectDestination,
    selectOrigin,
    setOriginToMyLocation,
    swapLocations,
    clearRoute,
    saveDestination,
    removeSaved,
    clearRecent,
    planRoute
  ]);

  return (
    <AppContext.Provider value={value}>
      {children}
      <LocationPrimer
        visible={primerVisible}
        onAllow={() => finishLocationPrimer(true)}
        onCancel={() => finishLocationPrimer(false)}
      />
    </AppContext.Provider>
  );
}

function LocationPrimer({ visible, onAllow, onCancel }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.primerBackdrop}>
        <View style={styles.primerCard}>
          <View style={styles.primerIcon}>
            <MapPin size={22} color={colors.text} />
          </View>
          <Text style={styles.primerTitle}>Konumunu kullan</Text>
          <Text style={styles.primerText}>
            Yakınındaki durakları, canlı ETA’yı ve sana en yakın rotayı göstermek için konumuna
            ihtiyacımız var. Konumun cihazında kalır; reklam için kullanılmaz.
          </Text>
          <Pressable style={styles.primerPrimary} onPress={onAllow}>
            <Text style={styles.primerPrimaryText}>İzin Ver</Text>
          </Pressable>
          <Pressable style={styles.primerSecondary} onPress={onCancel}>
            <Text style={styles.primerSecondaryText}>Şimdi Değil</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  primerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  primerCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    backgroundColor: '#10141B',
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    alignItems: 'center'
  },
  primerIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  primerTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 8 },
  primerText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 16
  },
  primerPrimary: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primerPrimaryText: { color: colors.bg, fontSize: 14, fontWeight: '800' },
  primerSecondary: {
    width: '100%',
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6
  },
  primerSecondaryText: { color: colors.muted, fontSize: 13, fontWeight: '600' }
});
