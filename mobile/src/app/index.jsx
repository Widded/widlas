import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import * as Location from 'expo-location';
import {
  Search,
  X,
  MapPin,
  Crosshair,
  History,
  Menu,
  Bus,
  ChevronRight,
  ArrowLeftRight,
  Bookmark
} from 'lucide-react-native';

import { allStopsDB } from '../../src/data/db';
import { getNearestBus } from '../services/kentkart';
import { reverseGeocodeCoord } from '../services/api';
import { getLineColor } from '../lib/lineColors';
import { INITIAL_REGION, mapProvider, mapCustomStyle } from '../lib/mapStyle';
import { useApp } from '../state/AppContext';
import SearchSheet from '../components/SearchSheet';
import RouteSheet from '../components/RouteSheet';
import MenuSheet from '../components/MenuSheet';
import { OfflineBanner } from '../components/StateViews';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { colors, radius } from '../theme';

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

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    liveLocation,
    setLiveLocation,
    fromLocation,
    toLocation,
    routes,
    selectedIdx,
    loadingRoute,
    recentPlaces,
    requestLocation,
    ensureLocationPermission,
    selectDestination,
    selectOrigin,
    setOriginToMyLocation,
    swapLocations,
    clearRoute,
    saveDestination,
    showToast
  } = useApp();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTarget, setSearchTarget] = useState('to');
  const [pickTarget, setPickTarget] = useState(null);
  const [nearbyEta, setNearbyEta] = useState([]);
  const [mapReady, setMapReady] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const offline = useNetworkStatus();

  const mapRef = useRef(null);

  const activeRoute = routes?.[selectedIdx] || null;

  // Yakın duraklar (haritada işaretlenir, ilki kartta gösterilir)
  const nearbyStops = useMemo(() => {
    if (!liveLocation || routes) return [];
    const list = [];
    Object.values(allStopsDB).forEach((stop) => {
      if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) return;
      const distance = distanceMeters(liveLocation.lat, liveLocation.lon, stop.lat, stop.lon);
      if (distance < 900) list.push({ stop, distance });
    });
    list.sort((a, b) => a.distance - b.distance);
    return list.slice(0, 4);
  }, [liveLocation, routes]);
  const nearbyStop = nearbyStops[0] || null;

  // En yakın durağın canlı ETA'sı (gelmezse statik hat rozetleri kalır)
  useEffect(() => {
    const stop = nearbyStop?.stop;
    if (!stop?.id || offline) {
      setNearbyEta([]);
      return undefined;
    }
    let cancelled = false;
    setNearbyEta([]);
    getNearestBus({ stopId: stop.id, lat: stop.lat, lng: stop.lon })
      .then((json) => {
        if (cancelled) return;
        const soonest = new Map();
        (json.busList || []).forEach((bus) => {
          const code = String(bus.displayRouteCode || '');
          const eta = Number(bus.timeDiff);
          if (!code || !Number.isFinite(eta) || eta < 0) return;
          const prev = soonest.get(code);
          if (prev == null || eta < prev) soonest.set(code, eta);
        });
        setNearbyEta(
          [...soonest.entries()]
            .sort((a, b) => a[1] - b[1])
            .slice(0, 2)
            .map(([code, eta]) => ({ code, eta }))
        );
      })
      .catch(() => {
        if (!cancelled) setNearbyEta([]);
      });
    return () => {
      cancelled = true;
    };
  }, [nearbyStop?.stop, offline]);

  // Canlı konum takibi (konum butonu aç/kapa)
  useEffect(() => {
    if (!tracking) return undefined;
    let cancelled = false;
    let sub = null;

    (async () => {
      try {
        const allowed = await ensureLocationPermission();
        if (!allowed) {
          if (!cancelled) setTracking(false);
          return;
        }
        const subscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 4000,
            distanceInterval: 8
          },
          (loc) => {
            if (cancelled) return;
            setLiveLocation({ lat: loc.coords.latitude, lon: loc.coords.longitude });
          }
        );
        if (cancelled) subscription.remove();
        else sub = subscription;
      } catch {
        if (!cancelled) setTracking(false);
      }
    })();

    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [tracking, setLiveLocation, ensureLocationPermission]);

  const routeCoords = useMemo(() => {
    if (!activeRoute?.routeGeometry?.length) return [];
    return activeRoute.routeGeometry.map(([lat, lon]) => ({ latitude: lat, longitude: lon }));
  }, [activeRoute]);

  const fitRoute = useCallback(() => {
    if (!mapRef.current || !mapReady || !routeCoords.length) return;
    mapRef.current.fitToCoordinates(routeCoords, {
      edgePadding: { top: 150, right: 40, bottom: 420, left: 40 },
      animated: true
    });
  }, [mapReady, routeCoords]);

  useEffect(() => {
    fitRoute();
  }, [fitRoute]);

  const openSearch = (target) => {
    setSearchTarget(target);
    setSearchOpen(true);
  };

  const handleUseMyLocation = async (target) => {
    if (target === 'from') {
      await setOriginToMyLocation();
      return;
    }
    const loc = liveLocation || (await requestLocation());
    if (loc) {
      await selectDestination({ name: 'Mevcut Konumum', lat: loc.lat, lon: loc.lon });
    }
  };

  const handleMapPress = async (event) => {
    if (!pickTarget) return;
    const { latitude, longitude } = event.nativeEvent.coordinate;
    const target = pickTarget;
    setPickTarget(null);
    const name = await reverseGeocodeCoord(latitude, longitude).catch(() => 'Haritada seçilen konum');
    const place = { name: name || 'Haritada seçilen konum', lat: latitude, lon: longitude };
    if (target === 'from') await selectOrigin(place);
    else await selectDestination(place);
  };

  const stopForCard = nearbyStop?.stop;
  const lineBadges = nearbyEta.length
    ? nearbyEta
    : (stopForCard?.routes || []).slice(0, 2).map((code) => ({ code, eta: null }));

  return (
    <View style={styles.root}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={INITIAL_REGION}
        provider={mapProvider}
        customMapStyle={mapCustomStyle}
        userInterfaceStyle="dark"
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        onMapReady={() => setMapReady(true)}
        onPress={handleMapPress}
      >
        {routeCoords.length > 1 && (
          <>
            <Polyline
              coordinates={routeCoords}
              strokeColor="rgba(15, 23, 42, 0.85)"
              strokeWidth={8}
              lineCap="round"
              lineJoin="round"
            />
            <Polyline
              coordinates={routeCoords}
              strokeColor={activeRoute?.color || '#3B82F6'}
              strokeWidth={5}
              lineCap="round"
              lineJoin="round"
            />
          </>
        )}

        {liveLocation && (
          <Marker
            coordinate={{ latitude: liveLocation.lat, longitude: liveLocation.lon }}
            tracksViewChanges={false}
          >
            <View style={styles.userPuck}>
              <View style={styles.userPuckInner} />
            </View>
          </Marker>
        )}

        {fromLocation?.lat && (
          <Marker
            coordinate={{ latitude: fromLocation.lat, longitude: fromLocation.lon }}
            tracksViewChanges={false}
          >
            <View style={[styles.pin, { borderColor: colors.text }]} />
          </Marker>
        )}

        {toLocation?.lat && (
          <Marker
            coordinate={{ latitude: toLocation.lat, longitude: toLocation.lon }}
            tracksViewChanges={false}
          >
            <View style={[styles.pin, { borderColor: '#F87171' }]} />
          </Marker>
        )}

        {!routes &&
          nearbyStops.map(({ stop }, idx) => (
            <Marker
              key={`nearby_${stop.id || idx}`}
              coordinate={{ latitude: stop.lat, longitude: stop.lon }}
              tracksViewChanges={false}
              anchor={{ x: 0.5, y: 0.5 }}
              onPress={() =>
                router.push({ pathname: '/stop-live', params: { stopId: stop.id } })
              }
            >
              <View style={[styles.stopDot, idx === 0 && styles.stopDotNearest]}>
                <View style={styles.stopDotInner} />
              </View>
            </Marker>
          ))}

        {activeRoute?.startStop?.lat && activeRoute?.startStop?.lon && (
          <Marker
            coordinate={{ latitude: activeRoute.startStop.lat, longitude: activeRoute.startStop.lon }}
            tracksViewChanges={false}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.routePin}>
              <View
                style={[styles.routePinDot, { backgroundColor: activeRoute.color || '#3B82F6' }]}
              />
              <Text style={styles.routePinText}>Biniş</Text>
            </View>
          </Marker>
        )}

        {activeRoute?.isTransfer &&
          activeRoute?.transferStop?.lat &&
          activeRoute?.transferStop?.lon && (
            <Marker
              coordinate={{
                latitude: activeRoute.transferStop.lat,
                longitude: activeRoute.transferStop.lon
              }}
              tracksViewChanges={false}
              anchor={{ x: 0.5, y: 0.5 }}
            >
              <View style={styles.routePin}>
                <View style={[styles.routePinDot, { backgroundColor: '#F59E0B' }]} />
                <Text style={styles.routePinText}>Aktarma</Text>
              </View>
            </Marker>
          )}

        {activeRoute?.endStop?.lat && activeRoute?.endStop?.lon && (
          <Marker
            coordinate={{ latitude: activeRoute.endStop.lat, longitude: activeRoute.endStop.lon }}
            tracksViewChanges={false}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.routePin}>
              <View style={[styles.routePinDot, { backgroundColor: '#F87171' }]} />
              <Text style={styles.routePinText}>İniş</Text>
            </View>
          </Marker>
        )}
      </MapView>

      {/* Üst alan */}
      <View style={[styles.topWrap, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
        {offline && <OfflineBanner />}
        {routes && activeRoute ? (
          <View style={styles.routeHeader}>
            <Pressable style={styles.routeChip} onPress={() => openSearch('from')}>
              <View style={[styles.chipDot, { backgroundColor: colors.text }]} />
              <Text style={styles.routeChipText} numberOfLines={1}>
                {fromLocation?.name || 'Başlangıç'}
              </Text>
            </Pressable>
            <Pressable style={styles.swapBtn} onPress={swapLocations} hitSlop={6}>
              <ArrowLeftRight size={13} color={colors.muted} />
            </Pressable>
            <Pressable style={styles.routeChip} onPress={() => openSearch('to')}>
              <View style={[styles.chipDot, { backgroundColor: '#F87171' }]} />
              <Text style={styles.routeChipText} numberOfLines={1}>
                {toLocation?.name || 'Varış'}
              </Text>
              <Pressable onPress={saveDestination} hitSlop={6}>
                <Bookmark size={12} color={colors.muted} />
              </Pressable>
            </Pressable>
            <Pressable style={styles.closeRouteBtn} onPress={clearRoute} hitSlop={8}>
              <X size={17} color={colors.text} />
            </Pressable>
          </View>
        ) : (
          <Pressable style={styles.searchPill} onPress={() => openSearch('to')}>
            <View style={styles.searchDot} />
            <Text style={styles.searchText} numberOfLines={1}>
              {toLocation?.name || 'Nereye gitmek istiyorsun?'}
            </Text>
            <Search size={17} color={colors.muted} />
          </Pressable>
        )}

        {routes && activeRoute && (
          <View style={styles.routeToolsRow} pointerEvents="box-none">
            <Pressable style={styles.fitBtn} onPress={fitRoute}>
              <Crosshair size={14} color={colors.text} />
              <Text style={styles.fitBtnText}>Rotaya sığdır</Text>
            </Pressable>
          </View>
        )}

        {pickTarget && (
          <View style={styles.pickBanner}>
            <MapPin size={15} color={colors.text} />
            <Text style={styles.pickBannerText}>
              {pickTarget === 'from'
                ? 'Haritada kalkış noktasını seç'
                : 'Haritada varış noktasını seç'}
            </Text>
            <Pressable onPress={() => setPickTarget(null)}>
              <Text style={styles.pickCancel}>İptal</Text>
            </Pressable>
          </View>
        )}

        {!routes && recentPlaces.length > 0 && (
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
                onPress={() => selectDestination(place)}
              >
                <History size={12} color={colors.dim} />
                <Text style={styles.recentChipText} numberOfLines={1}>
                  {place.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {!routes && !pickTarget && nearbyStop && (
          <Pressable
            style={styles.nearbyCard}
            onPress={() =>
              router.push({ pathname: '/stop-live', params: { stopId: nearbyStop.stop.id } })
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
              {lineBadges.map(({ code, eta }) => (
                <View key={code} style={styles.nearbyLine}>
                  <View style={[styles.badge, { backgroundColor: getLineColor(code) }]}>
                    <Text style={styles.badgeText}>{code}</Text>
                  </View>
                  {eta != null && <Text style={styles.etaText}>{eta}′</Text>}
                </View>
              ))}
            </View>
            <ChevronRight size={15} color={colors.dim} />
          </Pressable>
        )}

        {!routes && !pickTarget && !nearbyStop && (
          <Pressable
            style={styles.nearbyCard}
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

      {routes && <RouteSheet bottomInset={insets.bottom} />}

      {!routes && !pickTarget && (
        <View style={[styles.quickNav, { bottom: insets.bottom + 68 }]} pointerEvents="box-none">
          <Pressable style={styles.quickNavBtn} onPress={() => router.push('/live')}>
            <Bus size={14} color={colors.text} />
            <Text style={styles.quickNavText}>Otobüs Nerede?</Text>
          </Pressable>
          <Pressable style={styles.quickNavBtn} onPress={() => router.push('/stop-live')}>
            <MapPin size={14} color={colors.text} />
            <Text style={styles.quickNavText}>Durakta Ne Var?</Text>
          </Pressable>
        </View>
      )}

      {!routes && (
        <View style={[styles.bottomRow, { bottom: insets.bottom + 18 }]} pointerEvents="box-none">
          <Pressable
            style={[styles.locateBtn, tracking && styles.locateBtnActive]}
            onPress={async () => {
              if (tracking) {
                setTracking(false);
                return;
              }
              const loc = liveLocation || (await requestLocation());
              if (!loc) return;
              setTracking(true);
              mapRef.current?.animateToRegion(
                {
                  latitude: loc.lat,
                  longitude: loc.lon,
                  latitudeDelta: 0.02,
                  longitudeDelta: 0.02
                },
                500
              );
            }}
          >
            <Crosshair size={19} color={tracking ? colors.blue : colors.text} />
            {tracking && <View style={styles.locateDot} />}
          </Pressable>
          <Pressable style={styles.menuBtn} onPress={() => setMenuOpen(true)}>
            <Menu size={17} color={colors.text} />
            <Text style={styles.menuBtnText}>Menü</Text>
          </Pressable>
        </View>
      )}

      <SearchSheet
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        initialTarget={searchTarget}
        onSelect={(place, target) => {
          if (target === 'from') selectOrigin(place);
          else selectDestination(place);
        }}
        onSelectLine={(line) => router.push(`/line/${line.code}`)}
        onUseMyLocation={handleUseMyLocation}
        onPickOnMap={(target) => setPickTarget(target)}
      />

      <MenuSheet visible={menuOpen} onClose={() => setMenuOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  map: { flex: 1 },
  topWrap: { position: 'absolute', left: 14, right: 14, gap: 10 },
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
  searchDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#F87171' },
  searchText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  routeHeader: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  routeChip: {
    flex: 1,
    height: 46,
    borderRadius: 15,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  routeChipText: { flex: 1, color: colors.text, fontSize: 11.5, fontWeight: '600' },
  swapBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  closeRouteBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pickBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: 'rgba(17, 21, 27, 0.96)',
    borderWidth: 1,
    borderColor: colors.border
  },
  pickBannerText: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '600' },
  pickCancel: { color: colors.muted, fontSize: 12, fontWeight: '700' },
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
  nearbyLines: { flexDirection: 'row', gap: 5 },
  nearbyLine: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  badge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, minWidth: 24, alignItems: 'center' },
  badgeText: { color: colors.white, fontSize: 10, fontWeight: '800' },
  etaText: { color: colors.text, fontSize: 10.5, fontWeight: '700' },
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
  routeToolsRow: { flexDirection: 'row' },
  fitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border
  },
  fitBtnText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },
  quickNav: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8
  },
  quickNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border
  },
  quickNavText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  bottomRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  locateBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  locateBtnActive: { borderColor: 'rgba(96, 165, 250, 0.55)' },
  locateDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.blue
  },
  menuBtn: {
    height: 42,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  menuBtnText: { color: colors.text, fontSize: 13, fontWeight: '700' },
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
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(17, 21, 27, 0.92)',
    borderWidth: 2,
    borderColor: '#9AA3AF',
    alignItems: 'center',
    justifyContent: 'center'
  },
  stopDotNearest: { width: 20, height: 20, borderRadius: 10, borderColor: '#2DD4BF' },
  stopDotInner: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.white },
  routePin: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 21, 27, 0.96)',
    borderWidth: 1,
    borderColor: colors.border
  },
  routePinDot: { width: 7, height: 7, borderRadius: 4 },
  routePinText: { color: colors.text, fontSize: 10, fontWeight: '800' }
});
