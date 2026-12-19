import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import {
  Search,
  X,
  MapPin,
  Crosshair,
  History,
  Bus,
  ChevronRight,
  ArrowLeftRight,
  Bookmark,
  Route as RouteIcon
} from 'lucide-react-native';

import { allStopsDB } from '../../src/data/db';
import { getNearestBus } from '../services/kentkart';
import { reverseGeocodeCoord } from '../services/api';
import { getLineColor } from '../lib/lineColors';
import { INITIAL_REGION, mapProvider, mapCustomStyle, mapType } from '../lib/mapStyle';
import { useApp } from '../state/AppContext';
import SearchSheet from '../components/SearchSheet';
import RouteSheet from '../components/RouteSheet';
import RecentSheet from '../components/RecentSheet';
import HeadingCone from '../components/HeadingCone';
import { OfflineBanner } from '../components/StateViews';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { colors, radius } from '../theme';

const ACCENT = '#FF6B6B';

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
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { height: winHeight } = useWindowDimensions();
  const {
    liveLocation,
    fromLocation,
    toLocation,
    routes,
    selectedIdx,
    loadingRoute,
    recentPlaces,
    requestLocation,
    selectDestination,
    selectOrigin,
    setOriginToMyLocation,
    swapLocations,
    clearRoute,
    noRoutes,
    showToast
  } = useApp();

  const [searchOpen, setSearchOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [searchTarget, setSearchTarget] = useState('to');
  const [pickTarget, setPickTarget] = useState(null);
  const [nearbyEta, setNearbyEta] = useState([]);
  const [mapReady, setMapReady] = useState(false);
  const [mapDelta, setMapDelta] = useState(INITIAL_REGION.latitudeDelta);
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

  // En yakın durağın canlı ETA'sı (gelmezse statik hat rozetleri kalır); odaktayken 5 sn'de bir yenilenir.
  useEffect(() => {
    const stop = nearbyStop?.stop;
    if (!stop?.id || offline || !isFocused) {
      setNearbyEta([]);
      return undefined;
    }
    let cancelled = false;
    setNearbyEta([]);
    const load = () => {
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
          // Sessiz yenilemede mevcut rozetler korunur.
        });
    };
    load();
    const timer = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [nearbyStop?.stop, offline, isFocused]);

  const routeCoords = useMemo(() => {
    const geometries = [];
    if (activeRoute?.routeGeometry?.length > 1) geometries.push(activeRoute.routeGeometry);
    if (activeRoute?.routeGeometry1?.length > 1) geometries.push(activeRoute.routeGeometry1);
    if (activeRoute?.routeGeometry2?.length > 1) geometries.push(activeRoute.routeGeometry2);
    return geometries.flatMap((geometry) =>
      geometry.map(([lat, lon]) => ({ latitude: lat, longitude: lon }))
    );
  }, [activeRoute]);

  const walkOriginLat =
    fromLocation?.lat && fromLocation?.lon ? fromLocation.lat : liveLocation?.lat;
  const walkOriginLon =
    fromLocation?.lat && fromLocation?.lon ? fromLocation.lon : liveLocation?.lon;

  const walkStartLeg = useMemo(() => {
    const start = activeRoute?.startStop;
    if (
      !start?.lat ||
      !start?.lon ||
      !Number.isFinite(walkOriginLat) ||
      !Number.isFinite(walkOriginLon)
    ) {
      return [];
    }
    if (distanceMeters(walkOriginLat, walkOriginLon, start.lat, start.lon) < 15) return [];
    return [
      { latitude: walkOriginLat, longitude: walkOriginLon },
      { latitude: start.lat, longitude: start.lon }
    ];
  }, [activeRoute, walkOriginLat, walkOriginLon]);

  const walkEndLeg = useMemo(() => {
    const end = activeRoute?.endStop;
    if (!end?.lat || !end?.lon || !toLocation?.lat || !toLocation?.lon) return [];
    if (distanceMeters(end.lat, end.lon, toLocation.lat, toLocation.lon) < 15) return [];
    return [
      { latitude: end.lat, longitude: end.lon },
      { latitude: toLocation.lat, longitude: toLocation.lon }
    ];
  }, [activeRoute, toLocation]);

  const fitCoords = useMemo(() => {
    if (!activeRoute) return [];
    const points = [...routeCoords];
    if (walkStartLeg[0]) points.push(walkStartLeg[0]);
    if (walkEndLeg[1]) points.push(walkEndLeg[1]);
    if (fromLocation?.lat) points.push({ latitude: fromLocation.lat, longitude: fromLocation.lon });
    if (toLocation?.lat) points.push({ latitude: toLocation.lat, longitude: toLocation.lon });
    if (activeRoute?.startStop?.lat) {
      points.push({
        latitude: activeRoute.startStop.lat,
        longitude: activeRoute.startStop.lon
      });
    }
    if (activeRoute?.endStop?.lat) {
      points.push({ latitude: activeRoute.endStop.lat, longitude: activeRoute.endStop.lon });
    }
    return points;
  }, [routeCoords, walkStartLeg, walkEndLeg, fromLocation, toLocation, activeRoute]);

  const fitRoute = useCallback(() => {
    if (!mapRef.current || !mapReady || !fitCoords.length) return;
    mapRef.current.fitToCoordinates(fitCoords, {
      edgePadding: { top: 125, right: 40, bottom: Math.round(winHeight * 0.64), left: 40 },
      animated: true
    });
  }, [mapReady, fitCoords, winHeight]);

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
        mapType={mapType}
        userInterfaceStyle="dark"
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        onMapReady={() => setMapReady(true)}
        onPress={handleMapPress}
        onRegionChangeComplete={(region) => setMapDelta(region.latitudeDelta)}
      >
        {walkStartLeg.length === 2 && (
          <Polyline
            coordinates={walkStartLeg}
            strokeColor="#F8FAFC"
            strokeWidth={4}
            lineDashPattern={[2, 8]}
            lineCap="round"
          />
        )}
        {walkEndLeg.length === 2 && (
          <Polyline
            coordinates={walkEndLeg}
            strokeColor="#F8FAFC"
            strokeWidth={4}
            lineDashPattern={[2, 8]}
            lineCap="round"
          />
        )}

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
              strokeColor={ACCENT}
              strokeWidth={5}
              lineCap="round"
              lineJoin="round"
            />
          </>
        )}

        {liveLocation && (
          <>
            <HeadingCone
              latitude={liveLocation.lat}
              longitude={liveLocation.lon}
              mapDelta={mapDelta}
            />
            <Marker
              coordinate={{ latitude: liveLocation.lat, longitude: liveLocation.lon }}
              tracksViewChanges={false}
            >
              <View style={styles.userPuck}>
                <View style={styles.userPuckInner} />
              </View>
            </Marker>
          </>
        )}

        {fromLocation?.lat &&
          (!liveLocation ||
            distanceMeters(
              fromLocation.lat,
              fromLocation.lon,
              liveLocation.lat,
              liveLocation.lon
            ) > 25) && (
            <Marker
              coordinate={{ latitude: fromLocation.lat, longitude: fromLocation.lon }}
              tracksViewChanges={false}
            >
              <View style={[styles.pin, { borderColor: colors.text }]} />
            </Marker>
          )}

        {toLocation?.lat && (
          <Marker
            key={`to_${toLocation.name || ''}_${toLocation.lat}`}
            coordinate={{ latitude: toLocation.lat, longitude: toLocation.lon }}
            tracksViewChanges={false}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.destPin}>
              <View style={styles.destPinInner} />
            </View>
          </Marker>
        )}

        {!routes && !noRoutes && !loadingRoute &&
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
              <View style={[styles.routePinDot, { backgroundColor: ACCENT }]} />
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
        {(routes && activeRoute) || noRoutes || loadingRoute ? (
          <View style={styles.routeTopCard}>
            <View style={styles.routeLines}>
              <Pressable style={styles.routeLine} onPress={() => openSearch('from')}>
                <View style={styles.routeDot} />
                <Text style={styles.routeLineText} numberOfLines={1}>
                  {fromLocation?.name || 'Kalkış noktası'}
                </Text>
              </Pressable>
              <View style={styles.routeLineDivider} />
              <Pressable style={styles.routeLine} onPress={() => openSearch('to')}>
                <View style={[styles.routeDot, { backgroundColor: '#F87171' }]} />
                <Text style={styles.routeLineText} numberOfLines={1}>
                  {toLocation?.name || 'Varış noktası'}
                </Text>
              </Pressable>
            </View>
            <Pressable style={styles.routeIconBtn} onPress={swapLocations} hitSlop={6}>
              <ArrowLeftRight size={16} color={colors.text} />
            </Pressable>
            <Pressable style={styles.routeIconBtn} onPress={clearRoute} hitSlop={6}>
              <X size={17} color={colors.text} />
            </Pressable>
          </View>
        ) : (
          <View style={styles.searchRow}>
            <Pressable style={styles.searchPill} onPress={() => openSearch('to')}>
              <View style={styles.searchDot} />
              <Text style={styles.searchText} numberOfLines={1}>
                {toLocation?.name || 'Nereye gitmek istiyorsun?'}
              </Text>
              <Search size={17} color={colors.muted} />
            </Pressable>
            <Pressable
              style={styles.historyBtn}
              onPress={() => setHistoryOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Son aramalar"
            >
              <History size={20} color={colors.text} />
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

        {!routes && !noRoutes && !loadingRoute && !pickTarget && nearbyStop && (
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

        {!routes && !noRoutes && !loadingRoute && !pickTarget && !nearbyStop && (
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

      {(routes || noRoutes || loadingRoute) && (
        <RouteSheet
          bottomInset={insets.bottom}
          onChangeOrigin={() => openSearch('from')}
          onChangeDestination={() => {
            clearRoute();
            openSearch('to');
          }}
        />
      )}

      {!routes && !noRoutes && !loadingRoute && (
        <>
          <Pressable
            style={[styles.fab, { bottom: insets.bottom + 122 }]}
            onPress={() => router.push('/saved')}
            accessibilityRole="button"
            accessibilityLabel="Kaydedilenler"
          >
            <Bookmark size={18} color={colors.text} />
          </Pressable>
          <Pressable
            style={[styles.fab, { bottom: insets.bottom + 72 }]}
            onPress={async () => {
              const loc = liveLocation || (await requestLocation());
              if (!loc) return;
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
            <Crosshair size={19} color={colors.text} />
          </Pressable>
        </>
      )}

      {!routes && !noRoutes && !loadingRoute && (
        <View style={[styles.bottomRow, { bottom: insets.bottom + 18 }]} pointerEvents="box-none">
          <Pressable style={styles.mainNavBtn} onPress={() => router.push('/live')}>
            <Bus size={16} color={colors.text} />
            <Text style={styles.mainNavText} numberOfLines={1}>
              Nerede
            </Text>
          </Pressable>
          <Pressable
            style={styles.mainNavBtn}
            onPress={() =>
              router.push(
                nearbyStop
                  ? { pathname: '/stop-live', params: { stopId: nearbyStop.stop.id } }
                  : '/stop-live'
              )
            }
          >
            <MapPin size={16} color={colors.text} />
            <Text style={styles.mainNavText} numberOfLines={1}>
              Durağım
            </Text>
          </Pressable>
          <Pressable style={styles.mainNavBtn} onPress={() => router.push('/lines')}>
            <RouteIcon size={16} color={colors.text} />
            <Text style={styles.mainNavText} numberOfLines={1}>
              Hatlar
            </Text>
          </Pressable>
        </View>
      )}

      <RecentSheet
        visible={historyOpen}
        onClose={() => setHistoryOpen(false)}
        places={recentPlaces}
        onSelect={(place) => selectDestination(place)}
      />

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
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  map: { flex: 1 },
  topWrap: { position: 'absolute', left: 14, right: 14, gap: 10 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchPill: {
    flex: 1,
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
  historyBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  searchDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#F87171' },
  searchText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  routeTopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 5,
    borderRadius: 18,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border
  },
  routeLines: { flex: 1, minWidth: 0 },
  routeLine: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7 },
  routeLineDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.07)', marginLeft: 16 },
  routeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.text },
  routeLineText: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '600' },
  routeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.06)',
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
  bottomRow: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  fab: {
    position: 'absolute',
    right: 14,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mainNavBtn: {
    flex: 1,
    height: 42,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  mainNavText: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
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
  destPin: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255,107,107,0.22)',
    borderWidth: 2,
    borderColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center'
  },
  destPinInner: { width: 8, height: 8, borderRadius: 4, backgroundColor: ACCENT },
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
