import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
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
  ArrowUpDown,
  Bookmark,
  LocateFixed,
  Route as RouteIcon
} from 'lucide-react-native';

import { allStopsDB } from '../../src/data/db';
import { getNearestBus } from '../services/kentkart';
import { reverseGeocodeCoord } from '../services/api';
import { getLineColor, getLineInk } from '../lib/lineColors';
import { INITIAL_REGION, mapProvider, mapCustomStyle, mapType } from '../lib/mapStyle';
import { useApp } from '../state/AppContext';
import SearchSheet from '../components/SearchSheet';
import RouteSheet from '../components/RouteSheet';
import RecentSheet from '../components/RecentSheet';
import HeadingCone from '../components/HeadingCone';
import { OfflineBanner } from '../components/StateViews';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { colors } from '../theme';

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

const pointAlongGeometry = (geometry, fraction = 0.5) => {
  if (!Array.isArray(geometry) || geometry.length < 2) return null;
  const cumulative = [0];
  for (let i = 1; i < geometry.length; i += 1) {
    const [lat1, lon1] = geometry[i - 1];
    const [lat2, lon2] = geometry[i];
    cumulative.push(cumulative[i - 1] + distanceMeters(lat1, lon1, lat2, lon2));
  }
  const total = cumulative[cumulative.length - 1];
  if (total < 1) return null;
  const target = total * fraction;
  let seg = 1;
  while (seg < cumulative.length && cumulative[seg] < target) seg += 1;
  if (seg >= geometry.length) seg = geometry.length - 1;
  const segLen = Math.max(1, cumulative[seg] - cumulative[seg - 1]);
  const t = (target - cumulative[seg - 1]) / segLen;
  const [lat1, lon1] = geometry[seg - 1];
  const [lat2, lon2] = geometry[seg];
  return { latitude: lat1 + (lat2 - lat1) * t, longitude: lon1 + (lon2 - lon1) * t };
};

const ROUTE_TEXT = '#E6ECE9';
const ROUTE_MINT = '#5EEAD4';
const ROUTE_DEST = '#F43F5E';
const BG = '#0F1413';
const TEXT = ROUTE_TEXT;
const SUB = '#BCC9C6';
const MUTED = '#8C9D9D';
const MINT = ROUTE_MINT;

export default function HomeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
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
    clearRecent,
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

  useEffect(() => {
    const target = params?.search;
    if (target !== 'to' && target !== 'from') return;
    setSearchTarget(target);
    setSearchOpen(true);
  }, [params?.search]);

  const activeRoute = routes?.[selectedIdx] || null;
  const routeMode = Boolean(routes || noRoutes || loadingRoute);
  const routeOrigin =
    fromLocation?.lat && fromLocation?.lon ? fromLocation : liveLocation;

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
              .slice(0, 3)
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

  const routeLegs = useMemo(() => {
    if (!activeRoute) return [];
    const toCoords = (geometry) =>
      (geometry || []).map(([lat, lon]) => ({ latitude: lat, longitude: lon }));
    const makeLeg = (key, code, color, geometry) => ({
      key,
      code,
      color,
      coordinates: toCoords(geometry),
      labelPoint: pointAlongGeometry(geometry, 0.5)
    });
    if (activeRoute.isTransfer) {
      return [
        makeLeg(
          'leg1',
          activeRoute.line1 || activeRoute.legs?.[0]?.line || '',
          activeRoute.color || '#3B82F6',
          activeRoute.routeGeometry1
        ),
        makeLeg(
          'leg2',
          activeRoute.line2 || activeRoute.legs?.[1]?.line || '',
          activeRoute.color2 || '#F59E0B',
          activeRoute.routeGeometry2
        )
      ].filter((leg) => leg.coordinates.length > 1);
    }
    const leg = makeLeg(
      'leg1',
      activeRoute.name || activeRoute.legs?.[0]?.line || '',
      activeRoute.color || '#3B82F6',
      activeRoute.routeGeometry
    );
    return leg.coordinates.length > 1 ? [leg] : [];
  }, [activeRoute]);

  const routeCoords = useMemo(
    () => routeLegs.flatMap((leg) => leg.coordinates),
    [routeLegs]
  );

  const routeStopPills = useMemo(() => {
    if (!activeRoute || activeRoute.isWalkOnly || activeRoute.id === 'walk_only') return [];
    const pills = [];
    const start = activeRoute.startStop;
    if (start?.lat && start?.lon && start?.name) {
      pills.push({
        key: 'start',
        name: start.name,
        latitude: start.lat,
        longitude: start.lon,
        color: activeRoute.color || '#3B82F6'
      });
    }
    const transfer = activeRoute.transferStop;
    if (activeRoute.isTransfer && transfer?.lat && transfer?.lon) {
      pills.push({
        key: 'transfer',
        name: transfer.name || 'Aktarma',
        latitude: transfer.lat,
        longitude: transfer.lon,
        color: activeRoute.color2 || '#F59E0B'
      });
    }
    return pills;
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
      edgePadding: {
        top: insets.top + 96,
        right: 36,
        bottom: Math.round(winHeight * 0.5),
        left: 36
      },
      animated: true
    });
  }, [insets.top, mapReady, fitCoords, winHeight]);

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
    if (target === 'from') {
      await selectOrigin(place);
      if (!toLocation?.lat) {
        setSearchTarget('to');
        setSearchOpen(true);
      }
    } else {
      await selectDestination(place);
    }
  };

  const stopForCard = nearbyStop?.stop;
  const lineBadges = nearbyEta.length
    ? nearbyEta.slice(0, 3)
    : [...new Set(stopForCard?.routes || [])].slice(0, 3).map((code) => ({ code, eta: null }));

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

        {routeLegs.map((leg) => (
          <React.Fragment key={leg.key}>
            <Polyline
              coordinates={leg.coordinates}
              strokeColor="rgba(15, 23, 42, 0.85)"
              strokeWidth={8}
              lineCap="round"
              lineJoin="round"
            />
            <Polyline
              coordinates={leg.coordinates}
              strokeColor={leg.color}
              strokeWidth={5}
              lineCap="round"
              lineJoin="round"
            />
          </React.Fragment>
        ))}

        {routeLegs.map((leg) =>
          leg.labelPoint && leg.code ? (
            <Marker
              key={`leg_label_${leg.key}`}
              coordinate={leg.labelPoint}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View collapsable={false} style={[styles.mapLinePill, { backgroundColor: leg.color }]}>
                <Text style={[styles.mapLinePillText, { color: getLineInk(leg.color) }]}>
                  {leg.code}
                </Text>
              </View>
            </Marker>
          ) : null
        )}

        {routeStopPills.map((pill) => (
          <Marker
            key={`stop_pill_${pill.key}`}
            coordinate={{ latitude: pill.latitude, longitude: pill.longitude }}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
          >
            <View collapsable={false} style={styles.mapStopPill}>
              <View style={[styles.mapStopPillDot, { backgroundColor: pill.color }]} />
              <Text style={styles.mapStopPillText} numberOfLines={1}>
                {pill.name}
              </Text>
            </View>
          </Marker>
        ))}

        {routeMode && routeOrigin?.lat && routeOrigin?.lon && (
          <Marker
            coordinate={{ latitude: routeOrigin.lat, longitude: routeOrigin.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
          >
            <View collapsable={false} style={styles.originDot}>
              <View style={styles.originDotInner} />
            </View>
          </Marker>
        )}

        {routeMode && toLocation?.lat && toLocation?.lon && (
          <Marker
            coordinate={{ latitude: toLocation.lat, longitude: toLocation.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
          >
            <View collapsable={false} style={styles.destDot}>
              <View style={styles.destDotInner} />
            </View>
          </Marker>
        )}

        {!routeMode && liveLocation && (
          <>
            <HeadingCone
              latitude={liveLocation.lat}
              longitude={liveLocation.lon}
              mapDelta={mapDelta}
            />
            <Marker
              coordinate={{ latitude: liveLocation.lat, longitude: liveLocation.lon }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View collapsable={false} style={styles.userHalo}>
                <View style={styles.userRing}>
                  <View style={styles.userDotCore} />
                </View>
              </View>
            </Marker>
          </>
        )}

        {!routeMode &&
          fromLocation?.lat &&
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
              <View collapsable={false} style={[styles.pin, { borderColor: colors.text }]} />
            </Marker>
          )}

        {!routeMode && toLocation?.lat && (
          <Marker
            key={`to_${toLocation.name || ''}_${toLocation.lat}`}
            coordinate={{ latitude: toLocation.lat, longitude: toLocation.lon }}
            tracksViewChanges={false}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View collapsable={false} style={styles.destPin}>
              <View style={styles.destPinInner} />
            </View>
          </Marker>
        )}

        {!routeMode &&
          nearbyStops.map(({ stop }, idx) => (
            <Marker
              key={`nearby_${stop.id || idx}`}
              coordinate={{ latitude: stop.lat, longitude: stop.lon }}
              tracksViewChanges={false}
              anchor={{ x: 0.5, y: 0.5 }}
              onPress={() =>
                router.push({ pathname: '/live', params: { stopId: stop.id } })
              }
            >
              <View collapsable={false} style={[styles.stopDot, idx === 0 && styles.stopDotNearest]} />
            </Marker>
          ))}
      </MapView>

      {/* Üst alan */}
      <View style={[styles.topWrap, { paddingTop: insets.top + 4 }]} pointerEvents="box-none">
        {offline && <OfflineBanner />}
        {routeMode ? (
          <View style={styles.routesHeader}>
            <Text style={styles.routesBreadcrumb}>Nerede? Rotalar</Text>
            <View style={styles.routeTopCard}>
              <View style={styles.routeLines}>
                <Pressable
                  style={({ pressed }) => [styles.routeLine, pressed && styles.pressed]}
                  onPress={() => openSearch('from')}
                  accessibilityRole="button"
                  accessibilityLabel="Kalkış noktasını değiştir"
                >
                  <View style={styles.routeDotOrigin} />
                  <Text style={styles.routeLineText} numberOfLines={1}>
                    {fromLocation?.name || 'Kalkış noktası'}
                  </Text>
                </Pressable>
                <View style={styles.routeDotConnector} />
                <Pressable
                  style={({ pressed }) => [styles.routeLine, pressed && styles.pressed]}
                  onPress={() => openSearch('to')}
                  accessibilityRole="button"
                  accessibilityLabel="Varış noktasını değiştir"
                >
                  <View style={styles.routeDotDest} />
                  <Text style={styles.routeLineText} numberOfLines={1}>
                    {toLocation?.name || 'Varış noktası'}
                  </Text>
                </Pressable>
              </View>
              <Pressable
                style={({ pressed }) => [styles.routeIconBtn, pressed && styles.pressed]}
                onPress={swapLocations}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Kalkış ve varışı değiştir"
              >
                <ArrowUpDown size={17} color={ROUTE_TEXT} />
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.routeIconBtn, pressed && styles.pressed]}
                onPress={clearRoute}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Rotayı temizle"
              >
                <X size={18} color={ROUTE_TEXT} />
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <Text style={styles.homeBreadcrumb}>Nerede? Harita</Text>
            <View style={styles.searchPill}>
              <Pressable
                style={({ pressed }) => [styles.searchMain, pressed && styles.pressed]}
                onPress={() => openSearch('to')}
                accessibilityRole="button"
                accessibilityLabel="Nereye gitmek istiyorsun? Arama yap"
              >
                <Search size={18} color={SUB} />
                <Text
                  style={[styles.searchText, !toLocation?.name && styles.searchPlaceholder]}
                  numberOfLines={1}
                >
                  {toLocation?.name || 'Nereye gitmek istiyorsun?'}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.searchHistoryBtn, pressed && styles.pressed]}
                onPress={() => setHistoryOpen(true)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Son aramalar"
              >
                <History size={20} color={TEXT} />
              </Pressable>
            </View>
          </>
        )}

        {pickTarget && (
          <View style={styles.pickBanner}>
            <MapPin size={15} color={colors.text} />
            <Text style={styles.pickBannerText}>
              {pickTarget === 'from'
                ? 'Haritada kalkış noktasını seç'
                : 'Haritada varış noktasını seç'}
            </Text>
            <Pressable
              onPress={() => setPickTarget(null)}
              hitSlop={10}
              style={styles.pickCancelBtn}
              accessibilityRole="button"
              accessibilityLabel="İptal"
            >
              <Text style={styles.pickCancel}>İptal</Text>
            </Pressable>
          </View>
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
          {!pickTarget && nearbyStop && (
            <Pressable
              style={({ pressed }) => [
                styles.nearbyCard,
                { bottom: insets.bottom + 88 },
                pressed && styles.pressed
              ]}
              onPress={() =>
                router.push({ pathname: '/live', params: { stopId: nearbyStop.stop.id } })
              }
              accessibilityRole="button"
              accessibilityLabel={`Yakındaki durak ${nearbyStop.stop.name}, ${Math.round(
                nearbyStop.distance
              )} metre. Canlı seferleri gör`}
            >
              <View style={styles.nearbyTop}>
                <View style={styles.nearbyLiveDot} />
                <Text style={styles.nearbyName} numberOfLines={1}>
                  {nearbyStop.stop.name}
                </Text>
                <Text style={styles.nearbyDistance}>{Math.round(nearbyStop.distance)} m</Text>
                <ChevronRight size={16} color={MUTED} />
              </View>
              {lineBadges.length > 0 ? (
                <View style={styles.nearbyLines}>
                  {lineBadges.map(({ code, eta }) => {
                    const lineColor = getLineColor(code);
                    return (
                      <View key={code} style={styles.lineChip}>
                        <View style={[styles.badge, { backgroundColor: lineColor }]}>
                          <Text style={[styles.badgeText, { color: getLineInk(lineColor) }]}>
                            {code}
                          </Text>
                        </View>
                        {eta != null ? (
                          <Text style={styles.lineChipEta}>{Math.round(eta)} dk</Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </Pressable>
          )}

          {!pickTarget && !nearbyStop && (
            <Pressable
              style={({ pressed }) => [
                styles.nearbyCard,
                { bottom: insets.bottom + 88 },
                pressed && styles.pressed
              ]}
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
              accessibilityRole="button"
              accessibilityLabel="Konumumu kullan, yakındaki durakları bul"
            >
              <View style={styles.nearbyTop}>
                <View style={styles.nearbyIcon}>
                  <Crosshair size={17} color={MINT} />
                </View>
                <View style={styles.nearbyMain}>
                  <Text style={styles.nearbyName}>Yakındaki duraklar</Text>
                  <Text style={styles.nearbySub}>Konumunu kullanarak en yakın durağı gör</Text>
                </View>
                <ChevronRight size={16} color={MUTED} />
              </View>
            </Pressable>
          )}

          <Pressable
            style={({ pressed }) => [
              styles.recenterFab,
              { bottom: insets.bottom + (nearbyStop && !pickTarget ? 190 : 168) },
              pressed && styles.pressed
            ]}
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
            accessibilityRole="button"
            accessibilityLabel="Konumuma dön"
          >
            <LocateFixed size={20} color={MINT} />
          </Pressable>

          <View style={[styles.dock, { bottom: insets.bottom + 14 }]}>
            <Pressable
              style={({ pressed }) => [styles.dockItem, pressed && styles.dockItemPressed]}
              onPress={() =>
                router.push(
                  nearbyStop
                    ? { pathname: '/live', params: { stopId: nearbyStop.stop.id } }
                    : '/live'
                )
              }
              accessibilityRole="button"
              accessibilityLabel="Otobüs Nerede?"
            >
              <Bus size={19} color={SUB} />
              <Text style={styles.dockText} numberOfLines={1}>
                Nerede
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.dockItem, pressed && styles.dockItemPressed]}
              onPress={() => router.push('/lines')}
              accessibilityRole="button"
              accessibilityLabel="Hatlar"
            >
              <RouteIcon size={19} color={SUB} />
              <Text style={styles.dockText} numberOfLines={1}>
                Hatlar
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.dockItem, pressed && styles.dockItemPressed]}
              onPress={() => router.push('/saved')}
              accessibilityRole="button"
              accessibilityLabel="Kaydedilen yerler"
            >
              <Bookmark size={19} color={SUB} />
              <Text style={styles.dockText} numberOfLines={1}>
                Kayıtlı
              </Text>
            </Pressable>
          </View>
        </>
      )}

      <RecentSheet
        visible={historyOpen}
        onClose={() => setHistoryOpen(false)}
        places={recentPlaces}
        onSelect={(place) => selectDestination(place)}
        onClear={clearRecent}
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
  root: { flex: 1, backgroundColor: BG },
  map: { flex: 1 },
  pressed: { opacity: 0.82 },
  topWrap: { position: 'absolute', left: 14, right: 14, gap: 10 },
  homeBreadcrumb: {
    color: TEXT,
    fontSize: 16,
    fontWeight: '800',
    marginLeft: 4,
    letterSpacing: -0.2
  },
  searchPill: {
    height: 54,
    borderRadius: 999,
    backgroundColor: 'rgba(20, 27, 26, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    paddingLeft: 16,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  searchMain: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  searchHistoryBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center'
  },
  searchText: { flex: 1, color: TEXT, fontSize: 14.5, fontWeight: '600' },
  searchPlaceholder: { color: SUB, fontWeight: '600' },
  routesHeader: { gap: 0 },
  routesBreadcrumb: {
    color: '#93A39D',
    fontSize: 12.5,
    fontWeight: '600',
    marginLeft: 4,
    marginBottom: 4
  },
  routeTopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 4,
    borderRadius: 20,
    backgroundColor: 'rgba(17, 23, 22, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)'
  },
  routeLines: { flex: 1, minWidth: 0 },
  routeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 6,
    minHeight: 32
  },
  routeDotOrigin: { width: 9, height: 9, borderRadius: 5, backgroundColor: ROUTE_MINT },
  routeDotDest: { width: 9, height: 9, borderRadius: 5, backgroundColor: ROUTE_DEST },
  routeDotConnector: {
    width: 1,
    height: 10,
    marginLeft: 4,
    backgroundColor: 'rgba(255,255,255,0.18)'
  },
  routeLineText: { flex: 1, color: ROUTE_TEXT, fontSize: 14.5, fontWeight: '700' },
  routeIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapLinePill: {
    width: 52,
    height: 26,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(9, 13, 12, 0.85)'
  },
  mapLinePillText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.1 },
  mapStopPill: {
    width: 140,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 7,
    paddingRight: 10,
    height: 28,
    borderRadius: 999,
    backgroundColor: 'rgba(13, 18, 17, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)'
  },
  mapStopPillDot: { width: 7, height: 7, borderRadius: 4 },
  mapStopPillText: { flexShrink: 1, color: ROUTE_TEXT, fontSize: 11, fontWeight: '700' },
  pickBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 13,
    paddingRight: 6,
    paddingVertical: 6,
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: 'rgba(13, 16, 22, 0.96)',
    borderWidth: 1,
    borderColor: colors.border
  },
  pickBannerText: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '600' },
  pickCancelBtn: {
    height: 36,
    paddingHorizontal: 11,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)'
  },
  pickCancel: { color: colors.text, fontSize: 11.5, fontWeight: '700' },
  nearbyCard: {
    position: 'absolute',
    left: 14,
    right: 14,
    gap: 10,
    padding: 14,
    borderRadius: 20,
    backgroundColor: 'rgba(20, 27, 26, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)'
  },
  nearbyTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nearbyLiveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#34D399' },
  nearbyIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(94,234,212,0.12)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  nearbyMain: { flex: 1, minWidth: 0, gap: 2 },
  nearbyName: { flex: 1, color: TEXT, fontSize: 15, fontWeight: '800', lineHeight: 19 },
  nearbyDistance: { color: SUB, fontSize: 12.5, fontWeight: '600' },
  nearbySub: { color: MUTED, fontSize: 12, fontWeight: '500', marginTop: 2 },
  nearbyLines: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  lineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 4,
    paddingRight: 10,
    height: 28,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.05)'
  },
  badge: {
    minWidth: 32,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeText: { fontSize: 11, fontWeight: '800' },
  lineChipEta: { color: TEXT, fontSize: 12, fontWeight: '700' },
  recenterFab: {
    position: 'absolute',
    right: 14,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(20, 27, 26, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  dock: {
    position: 'absolute',
    left: 14,
    right: 14,
    height: 64,
    paddingHorizontal: 6,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 24,
    backgroundColor: 'rgba(20, 27, 26, 0.97)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)'
  },
  dockItem: {
    flex: 1,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3
  },
  dockItemPressed: { backgroundColor: 'rgba(255,255,255,0.06)' },
  dockText: { color: SUB, fontSize: 10.5, fontWeight: '700' },
  userHalo: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(94,234,212,0.16)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  userRing: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(15,20,19,0.9)',
    borderWidth: 3,
    borderColor: MINT,
    alignItems: 'center',
    justifyContent: 'center'
  },
  userDotCore: { width: 9, height: 9, borderRadius: 5, backgroundColor: MINT },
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
    backgroundColor: 'rgba(244,63,94,0.22)',
    borderWidth: 2,
    borderColor: ROUTE_DEST,
    alignItems: 'center',
    justifyContent: 'center'
  },
  destPinInner: { width: 8, height: 8, borderRadius: 4, backgroundColor: ROUTE_DEST },
  stopDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(15, 20, 19, 0.55)',
    borderWidth: 2,
    borderColor: '#E6ECE9'
  },
  stopDotNearest: { width: 18, height: 18, borderRadius: 9, borderColor: '#FFFFFF' },
  originDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: ROUTE_MINT,
    alignItems: 'center',
    justifyContent: 'center'
  },
  originDotInner: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#0B100F' },
  destDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(244, 63, 94, 0.25)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  destDotInner: { width: 12, height: 12, borderRadius: 6, backgroundColor: ROUTE_DEST }
});
