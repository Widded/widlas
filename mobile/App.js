import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import {
  Search,
  X,
  MapPin,
  Crosshair,
  History,
  Bookmark,
  ChevronRight,
  Bus
} from 'lucide-react-native';

import { allStopsDB, etusLines } from './src/data/db';
import { calculateSmartRoute } from './src/data/routes';
import { POPULAR_PLACES } from './src/data/popularPlaces';
import { searchPlacesOnline } from './src/services/api';
import { getLineColor } from './src/lib/lineColors';
import { fmtDuration } from './src/lib/routeDisplay';
import {
  loadSavedPlaces,
  savePlace,
  loadRecentPlaces,
  addRecentPlace
} from './src/lib/storage';
import { colors, radius, spacing } from './src/theme';

const INITIAL_REGION = {
  latitude: 41.6771,
  longitude: 26.5557,
  latitudeDelta: 0.075,
  longitudeDelta: 0.075
};

// Android Google Maps için koyu stil (iOS'ta Apple Maps userInterfaceStyle ile kararır).
const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#161b22' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9aa3af' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#11151b' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#2b3340' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#141920' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#181f28' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#8b95a3' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#14231c' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#28313d' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3a4656' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#cbd5e1' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#1e2631' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0e1a24' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#5b7a8c' }] }
];

const distanceMeters = (lat1, lon1, lat2, lon2) => {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const isPlaceholder = (q) => !q || q.trim().length < 2;

export default function App() {
  return (
    <SafeAreaProvider>
      <Home />
    </SafeAreaProvider>
  );
}

function Home() {
  const insets = useSafeAreaInsets();

  const [liveLocation, setLiveLocation] = useState(null);
  const [nearbyStop, setNearbyStop] = useState(null);

  const [savedPlaces, setSavedPlaces] = useState([]);
  const [recentPlaces, setRecentPlaces] = useState([]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [fromLocation, setFromLocation] = useState(null);
  const [toLocation, setToLocation] = useState(null);
  const [routes, setRoutes] = useState(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loadingRoute, setLoadingRoute] = useState(false);

  const [activeLine, setActiveLine] = useState(null);
  const [toast, setToast] = useState(null);

  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const toastTimer = useRef(null);
  const requestIdRef = useRef(0);

  const showToast = useCallback((message) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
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

  // Açılış: izin daha önce verilmişse sessizce konum al.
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

  // En yakın durak
  useEffect(() => {
    if (!liveLocation || routes || activeLine) {
      setNearbyStop(null);
      return;
    }
    let best = null;
    Object.values(allStopsDB).forEach((stop) => {
      if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) return;
      const d = distanceMeters(liveLocation.lat, liveLocation.lon, stop.lat, stop.lon);
      if (!best || d < best.distance) best = { stop, distance: d };
    });
    setNearbyStop(best && best.distance < 900 ? best : null);
  }, [liveLocation, routes, activeLine]);

  // Arama
  useEffect(() => {
    if (!searchOpen) return undefined;
    if (isPlaceholder(query)) {
      setSearchResults([]);
      setSearching(false);
      return undefined;
    }
    const id = ++requestIdRef.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchPlacesOnline(query, { userLocation: liveLocation });
        if (id === requestIdRef.current) {
          setSearchResults(results.filter((item) => item.type !== 'line'));
        }
      } catch {
        if (id === requestIdRef.current) setSearchResults([]);
      } finally {
        if (id === requestIdRef.current) setSearching(false);
      }
    }, 280);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, searchOpen]);

  const lineMatches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    if (!/^[0-9k][0-9a-z]{0,3}$/.test(q)) return [];
    return Object.values(etusLines)
      .filter((line) => line.code.toLocaleLowerCase('tr').startsWith(q))
      .slice(0, 5);
  }, [query]);

  const activeRoute = routes?.[selectedIdx] || null;

  const mapLine = useMemo(() => {
    if (activeRoute?.routeGeometry?.length > 1) {
      return {
        coords: activeRoute.routeGeometry.map(([lat, lon]) => [lon, lat]),
        color: activeRoute.color || '#3B82F6'
      };
    }
    if (activeLine?.path?.length > 1) {
      const color = getLineColor(activeLine.code, activeLine.color);
      return {
        coords: activeLine.path.map(([lat, lon]) => [lon, lat]),
        color
      };
    }
    return null;
  }, [activeRoute, activeLine]);

  const lineCoords = useMemo(() => {
    if (!mapLine) return [];
    return mapLine.coords.map(([lon, lat]) => ({ latitude: lat, longitude: lon }));
  }, [mapLine]);

  const fitCoords = useCallback(
    (coords, padding = { top: 130, bottom: 320, left: 40, right: 40 }) => {
      if (!mapReady || !mapRef.current || !coords?.length) return;
      mapRef.current.fitToCoordinates(
        coords.map(([lat, lon]) => ({ latitude: lat, longitude: lon })),
        { edgePadding: padding, animated: true }
      );
    },
    [mapReady]
  );

  useEffect(() => {
    if (activeRoute?.routeGeometry?.length > 1) {
      const pts = activeRoute.routeGeometry.map(([lat, lon]) => [lat, lon]);
      fitCoords(pts);
    }
  }, [activeRoute, fitCoords]);

  const calculate = useCallback(
    async (origin, dest) => {
      setLoadingRoute(true);
      setActiveLine(null);
      try {
        const result = await calculateSmartRoute(origin.lat, origin.lon, dest.lat, dest.lon);
        const list = result?.routes || (Array.isArray(result) ? result : []);
        if (!list.length) {
          setRoutes(null);
          showToast('Bu noktalar arasında uygun rota bulunamadı.');
          return;
        }
        setRoutes(list);
        setSelectedIdx(0);
        const updatedRecent = await addRecentPlace(dest);
        setRecentPlaces(updatedRecent);
      } catch {
        showToast('Rota hesaplanırken bir sorun oluştu.');
      } finally {
        setLoadingRoute(false);
      }
    },
    [showToast]
  );

  const handleSelectPlace = useCallback(
    async (place) => {
      setSearchOpen(false);
      setQuery('');
      setSearchResults([]);
      setActiveLine(null);
      setToLocation(place);

      let origin = liveLocation || fromLocation;
      if (!origin) {
        origin = await requestLocation();
      }
      if (!origin) {
        setRoutes(null);
        return;
      }
      setFromLocation(origin);
      await calculate(origin, place);
    },
    [liveLocation, fromLocation, requestLocation, calculate]
  );

  const handleSelectLine = useCallback(
    (line) => {
      setSearchOpen(false);
      setQuery('');
      setSearchResults([]);
      setRoutes(null);
      setToLocation(null);
      const dir = line.directions?.[0];
      if (!dir) return;
      setActiveLine({ ...line, path: dir.path, headSign: dir.headSign });
      fitCoords(dir.path || [], { top: 120, bottom: 160, left: 40, right: 40 });
    },
    [fitCoords]
  );

  const clearRoute = () => {
    setRoutes(null);
    setSelectedIdx(0);
    setToLocation(null);
  };

  const handleSaveDestination = async () => {
    if (!toLocation) return;
    const next = await savePlace(toLocation);
    setSavedPlaces(next);
    showToast('Hedef kaydedildi.');
  };

  const lines = nearbyStop?.stop?.routes || [];

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={INITIAL_REGION}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        customMapStyle={Platform.OS === 'android' ? DARK_MAP_STYLE : undefined}
        userInterfaceStyle="dark"
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        onMapReady={() => setMapReady(true)}
      >
        {lineCoords.length > 1 && (
          <>
            <Polyline
              coordinates={lineCoords}
              strokeColor="rgba(15, 23, 42, 0.85)"
              strokeWidth={8}
              lineCap="round"
              lineJoin="round"
            />
            <Polyline
              coordinates={lineCoords}
              strokeColor={mapLine.color}
              strokeWidth={5}
              lineCap="round"
              lineJoin="round"
            />
          </>
        )}

        {liveLocation && (
          <Marker
            coordinate={{ latitude: liveLocation.lat, longitude: liveLocation.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.userPuck}>
              <View style={styles.userPuckInner} />
            </View>
          </Marker>
        )}

        {fromLocation && (
          <Marker
            coordinate={{ latitude: fromLocation.lat, longitude: fromLocation.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={[styles.pin, { borderColor: colors.text }]} />
          </Marker>
        )}

        {toLocation && (
          <Marker
            coordinate={{ latitude: toLocation.lat, longitude: toLocation.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={[styles.pin, { borderColor: '#F87171' }]} />
          </Marker>
        )}

        {activeLine && activeLine.path?.length > 0 && (
          <>
            <Marker
              coordinate={{
                latitude: activeLine.path[0][0],
                longitude: activeLine.path[0][1]
              }}
              anchor={{ x: 0.5, y: 0.5 }}
            >
              <View
                style={[
                  styles.stopDot,
                  { borderColor: getLineColor(activeLine.code, activeLine.color) }
                ]}
              />
            </Marker>
            <Marker
              coordinate={{
                latitude: activeLine.path[activeLine.path.length - 1][0],
                longitude: activeLine.path[activeLine.path.length - 1][1]
              }}
              anchor={{ x: 0.5, y: 0.5 }}
            >
              <View
                style={[
                  styles.stopDot,
                  { borderColor: getLineColor(activeLine.code, activeLine.color) }
                ]}
              />
            </Marker>
          </>
        )}
      </MapView>

      {/* Üst arama çubuğu + kartlar */}
      <View style={[styles.topWrap, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
        <Pressable
          style={styles.searchPill}
          onPress={() => {
            setActiveLine(null);
            setSearchOpen(true);
          }}
        >
          <View style={styles.searchDot} />
          <Text
            style={[styles.searchText, !toLocation?.name && styles.searchPlaceholder]}
            numberOfLines={1}
          >
            {toLocation?.name || 'Nereye gitmek istiyorsun?'}
          </Text>
          <Search size={17} color={colors.muted} />
        </Pressable>

        {!routes && !activeLine && recentPlaces.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.recentRow}
            contentContainerStyle={styles.recentRowContent}
          >
            {recentPlaces.slice(0, 4).map((place, idx) => (
              <Pressable
                key={`recent_${idx}_${place.name}`}
                style={styles.recentChip}
                onPress={() => handleSelectPlace(place)}
              >
                <History size={12} color={colors.dim} />
                <Text style={styles.recentChipText} numberOfLines={1}>
                  {place.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {!routes && !activeLine && nearbyStop && (
          <Pressable
            style={styles.nearbyCard}
            onPress={() =>
              Alert.alert(
                nearbyStop.stop.name,
                `~${Math.max(1, Math.round(nearbyStop.distance / 70))} dk yürüme\nGeçen hatlar: ${
                  lines.length ? lines.join(', ') : '—'
                }`
              )
            }
          >
            <View style={styles.nearbyIcon}>
              <MapPin size={15} color={colors.muted} />
            </View>
            <View style={styles.nearbyMain}>
              <Text style={styles.nearbyName} numberOfLines={1}>
                {nearbyStop.stop.name}
              </Text>
              <Text style={styles.nearbySub}>
                {Math.round(nearbyStop.distance)} m · ~
                {Math.max(1, Math.round(nearbyStop.distance / 70))} dk yürüme
              </Text>
            </View>
            <View style={styles.nearbyLines}>
              {lines.slice(0, 2).map((code) => (
                <View
                  key={code}
                  style={[styles.lineBadge, { backgroundColor: getLineColor(code) }]}
                >
                  <Text style={styles.lineBadgeText}>{code}</Text>
                </View>
              ))}
            </View>
          </Pressable>
        )}

        {!routes && !activeLine && !nearbyStop && (
          <Pressable style={styles.nearbyCard} onPress={requestLocation}>
            <View style={styles.nearbyIcon}>
              <Crosshair size={15} color={colors.muted} />
            </View>
            <View style={styles.nearbyMain}>
              <Text style={styles.nearbyName}>Yakınımdaki duraklar</Text>
              <Text style={styles.nearbySub}>Konumunu kullanarak en yakın durağı bul</Text>
            </View>
            <ChevronRight size={15} color={colors.dim} />
          </Pressable>
        )}
      </View>

      {loadingRoute && (
        <View style={styles.loadingPill}>
          <ActivityIndicator size="small" color={colors.text} />
          <Text style={styles.loadingText}>En hızlı rota hesaplanıyor…</Text>
        </View>
      )}

      {activeLine && (
        <View style={[styles.lineBanner, { bottom: insets.bottom + 20 }]}>
          <View style={[styles.lineBadge, { backgroundColor: getLineColor(activeLine.code, activeLine.color) }]}>
            <Text style={styles.lineBadgeText}>{activeLine.code}</Text>
          </View>
          <Text style={styles.lineBannerText} numberOfLines={1}>
            {activeLine.headSign}
          </Text>
          <Pressable onPress={() => setActiveLine(null)} hitSlop={10}>
            <X size={18} color={colors.muted} />
          </Pressable>
        </View>
      )}

      {routes && activeRoute && (
        <RouteSheet
          routes={routes}
          selectedIdx={selectedIdx}
          onSelect={setSelectedIdx}
          activeRoute={activeRoute}
          toLocation={toLocation}
          bottomInset={insets.bottom}
          onClose={clearRoute}
          onSave={handleSaveDestination}
        />
      )}

      {!routes && !activeLine && (
        <Pressable
          style={[styles.locateButton, { bottom: insets.bottom + 20 }]}
          onPress={async () => {
            const loc = await requestLocation();
            if (loc) {
              mapRef.current?.animateToRegion(
                {
                  latitude: loc.lat,
                  longitude: loc.lon,
                  latitudeDelta: 0.02,
                  longitudeDelta: 0.02
                },
                500
              );
            }
          }}
        >
          <Crosshair size={19} color={colors.text} />
        </Pressable>
      )}

      {toast && (
        <View style={[styles.toast, { bottom: insets.bottom + (routes ? 320 : 80) }]}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}

      <SearchSheet
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        query={query}
        setQuery={setQuery}
        savedPlaces={savedPlaces}
        recentPlaces={recentPlaces}
        searchResults={searchResults}
        searching={searching}
        lineMatches={lineMatches}
        onSelectPlace={handleSelectPlace}
        onSelectLine={handleSelectLine}
        bottomInset={insets.bottom}
      />
    </View>
  );
}

function RouteSheet({ routes, selectedIdx, onSelect, activeRoute, toLocation, bottomInset, onClose, onSave }) {
  return (
    <View style={[styles.routeSheet, { paddingBottom: bottomInset + 14 }]}>
      <View style={styles.routeSheetHeader}>
        <Text style={styles.routeSheetTitle}>Rotalar</Text>
        <Text style={styles.routeSheetCount}>{routes.length} seçenek</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={onSave} hitSlop={8} style={styles.routeSheetIconBtn}>
          <Bookmark size={17} color={colors.muted} />
        </Pressable>
        <Pressable onPress={onClose} hitSlop={8} style={styles.routeSheetIconBtn}>
          <X size={19} color={colors.muted} />
        </Pressable>
      </View>
      <ScrollView style={styles.routeList} contentContainerStyle={{ gap: 8 }}>
        {routes.map((route, idx) => {
          const selected = idx === selectedIdx;
          const isTransfer = Boolean(route.isTransfer);
          const line1 = isTransfer
            ? route.line1 || route.legs?.[0]?.line || 'Hat'
            : route.name || route.lineCode || route.legs?.[0]?.line || 'Hat';
          const line2 = isTransfer ? route.line2 || route.legs?.[1]?.line : null;
          const color1 = route.color || '#3B82F6';
          const color2 = route.color2 || '#F59E0B';
          return (
            <Pressable
              key={`route_${idx}`}
              style={[styles.routeCard, selected && styles.routeCardSelected]}
              onPress={() => onSelect(idx)}
            >
              <View style={styles.routeBadges}>
                <View style={[styles.lineBadge, { backgroundColor: color1 }]}>
                  <Text style={styles.lineBadgeText}>{line1}</Text>
                </View>
                {line2 && (
                  <>
                    <Text style={styles.transferArrow}>→</Text>
                    <View style={[styles.lineBadge, { backgroundColor: color2 }]}>
                      <Text style={styles.lineBadgeText}>{line2}</Text>
                    </View>
                  </>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.routeTitleRow}>
                  <Text style={styles.routeDuration}>{fmtDuration(route.totalTime)}</Text>
                  {idx === 0 && <Text style={styles.fastestTag}>En hızlı</Text>}
                </View>
                <Text style={styles.routeMeta} numberOfLines={1}>
                  {route.startStop?.name || 'Biniş durağı'}
                  {isTransfer ? ` → ${route.transferStop?.name || 'Aktarma'}` : ''}
                </Text>
                <Text style={styles.routeMeta} numberOfLines={1}>
                  {route.isWalkOnly
                    ? toLocation?.name || 'Yürüyüş rotası'
                    : `${route.endStop?.name || 'İniş durağı'} · ${
                        route.isTransfer ? 'Aktarmalı' : 'Aktarmasız'
                      }`}
                </Text>
              </View>
              {selected && <ChevronRight size={16} color={colors.muted} />}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function SearchSheet({
  visible,
  onClose,
  query,
  setQuery,
  savedPlaces,
  recentPlaces,
  searchResults,
  searching,
  lineMatches,
  onSelectPlace,
  onSelectLine,
  bottomInset
}) {
  const hasQuery = !isPlaceholder(query);
  const recentFiltered = recentPlaces.filter(
    (place) => !savedPlaces.some((saved) => saved.name === place.name)
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.searchSheet, { paddingBottom: bottomInset + 10 }]}>
          <View style={styles.searchSheetHeader}>
            <View>
              <Text style={styles.eyebrow}>VARIŞ</Text>
              <Text style={styles.sheetTitle}>Nereye?</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <X size={18} color={colors.text} />
            </Pressable>
          </View>

          <View style={styles.searchInputWrap}>
            <Search size={16} color={colors.muted} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Durak, yer veya hat ara"
              placeholderTextColor={colors.muted}
              autoFocus
              autoCorrect={false}
              returnKeyType="search"
            />
            {query.length > 0 && (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <X size={15} color={colors.muted} />
              </Pressable>
            )}
          </View>

          <ScrollView
            style={styles.searchScroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 8 }}
          >
            {searching && (
              <View style={styles.searchStatus}>
                <ActivityIndicator size="small" color={colors.muted} />
                <Text style={styles.searchStatusText}>Aranıyor…</Text>
              </View>
            )}

            {!searching && lineMatches.length > 0 && (
              <SearchSection title="HATLAR">
                {lineMatches.map((line) => (
                  <SearchRow
                    key={`line_${line.code}`}
                    onPress={() => onSelectLine(line)}
                    icon={
                      <View
                        style={[
                          styles.lineBadgeLg,
                          { backgroundColor: getLineColor(line.code, line.color) }
                        ]}
                      >
                        <Text style={styles.lineBadgeText}>{line.code}</Text>
                      </View>
                    }
                    title={line.directions?.[0]?.headSign || `Hat ${line.code}`}
                    subtitle={`${line.directions?.length || 1} yön · Güzergahı haritada gör`}
                  />
                ))}
              </SearchSection>
            )}

            {!searching && hasQuery && searchResults.length > 0 && (
              <SearchSection title="SONUÇLAR">
                {searchResults.map((item, idx) => (
                  <SearchRow
                    key={`res_${idx}_${item.name}`}
                    onPress={() => onSelectPlace(item)}
                    icon={
                      <View style={styles.rowIcon}>
                        {item.type === 'stop' ? (
                          <Bus size={16} color={colors.muted} />
                        ) : (
                          <MapPin size={16} color={colors.muted} />
                        )}
                      </View>
                    }
                    title={item.name}
                    subtitle={
                      item.detail || (item.type === 'stop' ? 'ETUS Durağı' : 'Edirne')
                    }
                  />
                ))}
              </SearchSection>
            )}

            {!searching && hasQuery && searchResults.length === 0 && lineMatches.length === 0 && (
              <View style={styles.emptyState}>
                <Search size={24} color={colors.dim} />
                <Text style={styles.emptyTitle}>Sonuç bulunamadı</Text>
                <Text style={styles.emptySub}>Farklı bir isim veya hat kodu dene.</Text>
              </View>
            )}

            {!hasQuery && lineMatches.length === 0 && (
              <>
                {savedPlaces.length > 0 && (
                  <SearchSection title="KAYDEDİLENLER">
                    <View style={styles.chipRow}>
                      {savedPlaces.slice(0, 6).map((place, idx) => (
                        <Pressable
                          key={`saved_${idx}_${place.name}`}
                          style={styles.chip}
                          onPress={() => onSelectPlace(place)}
                        >
                          <Bookmark size={12} color={colors.dim} />
                          <Text style={styles.chipText} numberOfLines={1}>
                            {place.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </SearchSection>
                )}

                {recentFiltered.length > 0 && (
                  <SearchSection title="SON ARAMALAR">
                    <View style={styles.chipRow}>
                      {recentFiltered.slice(0, 6).map((place, idx) => (
                        <Pressable
                          key={`recent_${idx}_${place.name}`}
                          style={styles.chip}
                          onPress={() => onSelectPlace(place)}
                        >
                          <History size={12} color={colors.dim} />
                          <Text style={styles.chipText} numberOfLines={1}>
                            {place.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </SearchSection>
                )}

                <SearchSection title="POPÜLER NOKTALAR">
                  {POPULAR_PLACES.map((place) => (
                    <SearchRow
                      key={place.id}
                      onPress={() => onSelectPlace(place)}
                      icon={
                        <View style={styles.rowIcon}>
                          <MapPin size={16} color={colors.muted} />
                        </View>
                      }
                      title={place.name}
                      subtitle={place.subtitle}
                    />
                  ))}
                </SearchSection>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SearchSection({ title, children }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={{ gap: 8 }}>{children}</View>
    </View>
  );
}

function SearchRow({ onPress, icon, title, subtitle }) {
  return (
    <Pressable style={styles.resultRow} onPress={onPress}>
      {icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.resultTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.resultSub} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <ChevronRight size={16} color={colors.dim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  map: { flex: 1 },

  topWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    gap: 10
  },
  searchPill: {
    height: 54,
    borderRadius: 18,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  searchDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#F87171'
  },
  searchText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  searchPlaceholder: { color: colors.muted, fontWeight: '500' },

  recentRow: { marginHorizontal: -14 },
  recentRowContent: { paddingHorizontal: 14, gap: 6 },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(17, 21, 27, 0.9)',
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 190
  },
  recentChipText: { color: colors.muted, fontSize: 12, fontWeight: '600' },

  nearbyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 16,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border
  },
  nearbyIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  nearbyMain: { flex: 1, minWidth: 0, gap: 2 },
  nearbyName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  nearbySub: { color: colors.muted, fontSize: 11 },
  nearbyLines: { flexDirection: 'row', gap: 4 },

  lineBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    minWidth: 26,
    alignItems: 'center'
  },
  lineBadgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  lineBadgeLg: {
    width: 36,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center'
  },

  userPuck: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(96,165,250,0.22)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  userPuckInner: {
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.surface
  },
  pin: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 3
  },
  stopDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 3
  },

  loadingPill: {
    position: 'absolute',
    alignSelf: 'center',
    top: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(17, 21, 27, 0.96)',
    borderWidth: 1,
    borderColor: colors.border
  },
  loadingText: { color: colors.text, fontSize: 12.5, fontWeight: '600' },

  lineBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(17, 21, 27, 0.96)',
    borderWidth: 1,
    borderColor: colors.border
  },
  lineBannerText: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '600' },

  locateButton: {
    position: 'absolute',
    alignSelf: 'center',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },

  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '86%',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(17, 21, 27, 0.97)',
    borderWidth: 1,
    borderColor: colors.border
  },
  toastText: { color: colors.text, fontSize: 12.5, fontWeight: '600', textAlign: 'center' },

  routeSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '46%',
    backgroundColor: 'rgba(13, 16, 22, 0.98)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 12,
    paddingHorizontal: 14
  },
  routeSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
    marginBottom: 10
  },
  routeSheetTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  routeSheetCount: { color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  routeSheetIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)'
  },
  routeList: { maxHeight: 280 },
  routeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  routeCardSelected: {
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(255,255,255,0.07)'
  },
  routeBadges: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  transferArrow: { color: colors.muted, fontSize: 12 },
  routeTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  routeDuration: { color: colors.text, fontSize: 14, fontWeight: '800' },
  fastestTag: {
    color: colors.text,
    fontSize: 9.5,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.12)'
  },
  routeMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end'
  },
  searchSheet: {
    maxHeight: '88%',
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 14,
    paddingHorizontal: 16
  },
  searchSheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  eyebrow: { color: colors.dim, fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  sheetTitle: { color: colors.text, fontSize: 21, fontWeight: '800', marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    paddingHorizontal: 14
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 0 },
  searchScroll: { marginTop: 12 },
  searchStatus: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  searchStatusText: { color: colors.muted, fontSize: 12.5 },

  section: { marginBottom: 14, gap: 8 },
  sectionTitle: {
    color: colors.dim,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.6
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  resultTitle: { color: colors.text, fontSize: 13, fontWeight: '600' },
  resultSub: { color: colors.muted, fontSize: 11, marginTop: 1 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    maxWidth: '100%'
  },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '600', maxWidth: 180 },

  emptyState: { alignItems: 'center', paddingVertical: 34, gap: 6 },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  emptySub: { color: colors.muted, fontSize: 12 }
});
