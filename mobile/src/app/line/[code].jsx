import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import MapView, { Marker, Polyline } from 'react-native-maps';
import Svg, { Path } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowUp,
  Bookmark,
  Bus,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LocateFixed,
  Map as MapIcon,
  RefreshCw
} from 'lucide-react-native';

import { etusLines, allStopsDB } from '../../data/db';
import HeadingCone from '../../components/HeadingCone';
import { getLineColor, getLineInk } from '../../lib/lineColors';
import { arrivalTimesForStop, haversineMeters, mergeOfficialEta } from '../../lib/liveEta';
import { mapProvider, mapCustomStyle, mapType } from '../../lib/mapStyle';
import { getLineBuses, getNearestBus } from '../../services/kentkart';
import { useApp } from '../../state/AppContext';

const BG = '#070D0B';
const CARD = '#101817';
const CARD_BORDER = 'rgba(255,255,255,0.065)';
const DIVIDER = 'rgba(255,255,255,0.055)';
const TEXT = '#F4F8F6';
const SUBTLE = '#C7D2CE';
const MUTED = '#93A39D';
const MINT_BRIGHT = '#5EEAD4';
const LIVE_GREEN = '#34D399';
const SAVED_LINES_KEY = 'edirne_saved_lines_v1';

// Resmi hat çizgisi ile durak koordinatı 20-25 m kayabiliyor; haritadaki durak
// işaretlerini en yakın çizgi noktasına oturt (veri ve çizgi resmi kalır).
const STOP_SNAP_MAX_METERS = 60;
const projectStopToPath = (stop, path) => {
  const fallback = { latitude: stop.lat, longitude: stop.lon };
  if (!Array.isArray(path) || path.length < 2) return fallback;
  const kx = Math.cos((stop.lat * Math.PI) / 180) * 111320;
  const ky = 110540;
  let best = null;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i];
    if (![a[0], a[1], b[0], b[1]].every(Number.isFinite)) continue;
    const ax = (a[1] - stop.lon) * kx;
    const ay = (a[0] - stop.lat) * ky;
    const dx = (b[1] - stop.lon) * kx - ax;
    const dy = (b[0] - stop.lat) * ky - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = ax + t * dx;
    const y = ay + t * dy;
    const d2 = x * x + y * y;
    if (!best || d2 < best.d2) {
      best = { d2, latitude: stop.lat + y / ky, longitude: stop.lon + x / kx };
    }
  }
  if (!best || Math.sqrt(best.d2) > STOP_SNAP_MAX_METERS) return fallback;
  return { latitude: best.latitude, longitude: best.longitude };
};

const fmtDist = (m) => {
  if (m == null || !Number.isFinite(m)) return '';
  return m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`;
};

const fmtTime = (ts) =>
  new Date(ts).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

const destOf = (headSign) => {
  const parts = String(headSign || '').split(' - ');
  return parts.length > 1 ? parts[parts.length - 1] : String(headSign || '');
};

const formatHeadSign = (headSign) =>
  String(headSign || '')
    .split(' - ')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' → ');

// Web haritasındaki rota okları, çizgi etiketi ve durak rozetleri için geometri yardımcıları.
const getBearing = (lat1, lon1, lat2, lon2) => {
  if (lat1 === undefined || lon1 === undefined || lat2 === undefined || lon2 === undefined) {
    return 0;
  }
  const dLat1 = (lat1 * Math.PI) / 180;
  const dLat2 = (lat2 * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(dLat2);
  const x =
    Math.cos(dLat1) * Math.sin(dLat2) - Math.sin(dLat1) * Math.cos(dLat2) * Math.cos(dLon);
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
};

const buildDirectionArrows = (path, { maxArrows = 18, minSpacingM = 220 } = {}) => {
  if (!Array.isArray(path) || path.length < 2) return [];
  const cumulative = [0];
  for (let i = 1; i < path.length; i += 1) {
    const [lat1, lon1] = path[i - 1];
    const [lat2, lon2] = path[i];
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return [];
    cumulative.push(cumulative[i - 1] + haversineMeters(lat1, lon1, lat2, lon2));
  }
  const total = cumulative[cumulative.length - 1];
  if (total < 40) return [];
  const count = Math.min(maxArrows, Math.max(1, Math.floor(total / minSpacingM)));
  const spacing = total / (count + 1);
  const arrows = [];
  for (let i = 1; i <= count; i += 1) {
    const target = spacing * i;
    let segment = 1;
    while (segment < cumulative.length && cumulative[segment] < target) segment += 1;
    if (segment >= path.length) break;
    const segmentLength = Math.max(1, cumulative[segment] - cumulative[segment - 1]);
    const t = (target - cumulative[segment - 1]) / segmentLength;
    const [lat1, lon1] = path[segment - 1];
    const [lat2, lon2] = path[segment];
    arrows.push({
      lat: lat1 + (lat2 - lat1) * t,
      lon: lon1 + (lon2 - lon1) * t,
      bearing: getBearing(lat1, lon1, lat2, lon2)
    });
  }
  return arrows;
};

const pointAlongPath = (path, fraction) => {
  if (!Array.isArray(path) || path.length < 2) return null;
  const cumulative = [0];
  for (let i = 1; i < path.length; i += 1) {
    const [lat1, lon1] = path[i - 1];
    const [lat2, lon2] = path[i];
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;
    cumulative.push(cumulative[i - 1] + haversineMeters(lat1, lon1, lat2, lon2));
  }
  const total = cumulative[cumulative.length - 1];
  if (total < 1) return null;
  const target = total * fraction;
  let segment = 1;
  while (segment < cumulative.length && cumulative[segment] < target) segment += 1;
  if (segment >= path.length) segment = path.length - 1;
  const segmentLength = Math.max(1, cumulative[segment] - cumulative[segment - 1]);
  const t = (target - cumulative[segment - 1]) / segmentLength;
  const [lat1, lon1] = path[segment - 1];
  const [lat2, lon2] = path[segment];
  return { lat: lat1 + (lat2 - lat1) * t, lon: lon1 + (lon2 - lon1) * t };
};

const readSavedLines = async () => {
  try {
    const raw = await AsyncStorage.getItem(SAVED_LINES_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
};

const writeSavedLines = async (list) => {
  try {
    await AsyncStorage.setItem(SAVED_LINES_KEY, JSON.stringify(list));
  } catch {
    // depolama kapalıysa sessizce devam et
  }
};

export default function LineDetailScreen() {
  const { code } = useLocalSearchParams();
  const router = useRouter();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const line = etusLines[String(code || '')];
  const [dirIdx, setDirIdx] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [mapDelta, setMapDelta] = useState(0.05);
  const [buses, setBuses] = useState([]);
  const [officialNear, setOfficialNear] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [saved, setSaved] = useState(false);
  const [compact, setCompact] = useState(false);
  const { liveLocation } = useApp();
  const mapRef = useRef(null);
  const silentInFlightRef = useRef(false);
  const compactRef = useRef(false);
  const dragStartRef = useRef(0);
  // oxlint-disable-next-line react/refs
  const sheetOffset = useRef(new Animated.Value(0)).current;

  const dir = line?.directions?.[dirIdx] || line?.directions?.[0];
  const color = line ? getLineColor(line.code, line.color) : MINT_BRIGHT;
  const ink = getLineInk(color);
  const dirCount = line?.directions?.length || 1;
  const expandedHeight = Math.max(
    360,
    Math.min(Math.round(windowHeight * 0.58), windowHeight - 230)
  );
  const compactHeight = Math.min(
    expandedHeight,
    154 + Math.max(insets.bottom, 8)
  );
  const maxOffset = Math.max(0, expandedHeight - compactHeight);

  const animateSheet = useCallback(
    (toCompact) => {
      compactRef.current = toCompact;
      setCompact(toCompact);
      Animated.spring(sheetOffset, {
        toValue: toCompact ? maxOffset : 0,
        useNativeDriver: true,
        bounciness: 2,
        speed: 16
      }).start();
    },
    [maxOffset, sheetOffset]
  );

  useEffect(() => {
    sheetOffset.setValue(compactRef.current ? maxOffset : 0);
  }, [maxOffset, sheetOffset]);

  const panResponder = useMemo(
    () =>
      // oxlint-disable-next-line react/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dy) > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          Math.abs(gesture.dy) > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderGrant: () => {
          dragStartRef.current = compactRef.current ? maxOffset : 0;
          sheetOffset.stopAnimation((value) => {
            dragStartRef.current = value;
          });
        },
        onPanResponderMove: (_, gesture) => {
          const next = Math.max(0, Math.min(maxOffset, dragStartRef.current + gesture.dy));
          sheetOffset.setValue(next);
        },
        onPanResponderRelease: (_, gesture) => {
          const current = Math.max(
            0,
            Math.min(maxOffset, dragStartRef.current + gesture.dy)
          );
          const shouldCompact = current > maxOffset * 0.42 || gesture.vy > 0.55;
          animateSheet(shouldCompact);
        },
        onPanResponderTerminate: () => {
          animateSheet(compactRef.current);
        },
        onPanResponderTerminationRequest: () => false
      }),
    [animateSheet, maxOffset, sheetOffset]
  );

  const pathCoords = useMemo(
    () => (dir?.path || []).map(([lat, lon]) => ({ latitude: lat, longitude: lon })),
    [dir]
  );
  const routeArrows = useMemo(
    () => buildDirectionArrows(dir?.path || [], { maxArrows: 18 }),
    [dir]
  );
  const routeLabelPoint = useMemo(() => pointAlongPath(dir?.path || [], 0.5), [dir]);

  const stops = useMemo(
    () =>
      (dir?.stopIds || [])
        .map((id) => allStopsDB[id])
        .filter((s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon))
        .map((s) => ({ ...s, mapPos: projectStopToPath(s, dir?.path) })),
    [dir]
  );

  const nearest = useMemo(() => {
    if (!liveLocation || !stops.length) return null;
    let best = null;
    stops.forEach((stop, idx) => {
      const distance = haversineMeters(liveLocation.lat, liveLocation.lon, stop.lat, stop.lon);
      if (!best || distance < best.distance) best = { stop, distance, idx };
    });
    return best;
  }, [stops, liveLocation]);
  const nearestStop = nearest?.stop || null;

  const loadLive = useCallback(
    async (silent = false) => {
      if (!line || !dir) return;
      if (silent) {
        if (silentInFlightRef.current) return;
        silentInFlightRef.current = true;
      } else {
        setLoading(true);
        setError('');
      }
      try {
        const [lineBuses, near] = await Promise.all([
          getLineBuses({ code: line.code, direction: dirIdx }),
          nearestStop
            ? getNearestBus({
                stopId: nearestStop.id,
                lat: nearestStop.lat,
                lng: nearestStop.lon
              }).catch(() => null)
            : Promise.resolve(null)
        ]);
        setBuses(Array.isArray(lineBuses) ? lineBuses : []);
        setOfficialNear(Array.isArray(near?.busList) ? near.busList : []);
        setUpdatedAt(Date.now());
        setError('');
      } catch (e) {
        if (!silent) {
          setError(
            e?.message === 'api-origin-missing'
              ? 'Canlı veri adresi tanımlı değil (EXPO_PUBLIC_API_ORIGIN).'
              : 'Canlı veriler alınamadı. İnternetini kontrol edip tekrar dene.'
          );
        }
      } finally {
        if (silent) silentInFlightRef.current = false;
        else setLoading(false);
      }
    },
    [line, dir, dirIdx, nearestStop]
  );

  useEffect(() => {
    if (!line || !isFocused) return undefined;
    // oxlint-disable-next-line react/set-state-in-effect
    loadLive();
    const timer = setInterval(() => loadLive(true), 5000);
    return () => clearInterval(timer);
  }, [line, isFocused, loadLive]);

  useEffect(() => {
    let cancelled = false;
    if (!line?.code) return undefined;
    readSavedLines().then((list) => {
      if (!cancelled) setSaved(list.includes(String(line.code)));
    });
    return () => {
      cancelled = true;
    };
  }, [line?.code]);

  const fit = useCallback(() => {
    if (!mapReady || !mapRef.current || pathCoords.length < 2) return;
    mapRef.current.fitToCoordinates(pathCoords, {
      edgePadding: {
        top: insets.top + 78,
        right: 36,
        bottom: (compact ? compactHeight : expandedHeight) + 16,
        left: 36
      },
      animated: true
    });
  }, [mapReady, pathCoords, compact, compactHeight, expandedHeight, insets.top]);

  useEffect(() => {
    fit();
  }, [fit, dirIdx]);

  const recenter = useCallback(() => {
    if (liveLocation?.lat && mapRef.current) {
      mapRef.current.animateToRegion(
        {
          latitude: liveLocation.lat,
          longitude: liveLocation.lon,
          latitudeDelta: 0.012,
          longitudeDelta: 0.012
        },
        350
      );
    } else {
      fit();
    }
  }, [liveLocation, fit]);

  const toggleSaved = async () => {
    if (!line) return;
    const codeStr = String(line.code);
    const list = await readSavedLines();
    const exists = list.includes(codeStr);
    const next = exists ? list.filter((item) => item !== codeStr) : [codeStr, ...list];
    setSaved(!exists);
    await writeSavedLines(next);
  };

  const changeDirection = (idx) => {
    if (idx === dirIdx) return;
    setDirIdx(idx);
    setBuses([]);
    setOfficialNear([]);
    setUpdatedAt(null);
    setError('');
  };

  const mapBuses = useMemo(
    () =>
      buses.filter(
        (bus) =>
          Number.isFinite(Number(bus?.lat)) && Number.isFinite(Number(bus?.lng))
      ),
    [buses]
  );

  const stopsCount = dir?.stopIds?.length || 0;

  const nearestArrival = useMemo(() => {
    if (!line || !dir || !nearest) return null;
    const merged = mergeOfficialEta(buses, officialNear, line.code, dirIdx);
    const arrivals = arrivalTimesForStop({
      buses: merged,
      path: dir.path,
      targetStop: nearest.stop,
      stopCount: stopsCount || 20
    });
    return arrivals[0] || null;
  }, [line, dir, nearest, buses, officialNear, dirIdx, stopsCount]);

  if (!line) {
    return (
      <View style={styles.root}>
        <View style={{ paddingTop: insets.top + 8 }}>
          <View style={styles.breadcrumbWrap}>
            <Text style={styles.breadcrumb}>Nerede? Hat Detayı</Text>
          </View>
          <View style={styles.topbar}>
            <Pressable
              style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/lines'))}
              accessibilityRole="button"
              accessibilityLabel="Geri"
            >
              <ChevronLeft size={22} color={TEXT} />
            </Pressable>
            <Text style={styles.notFound}>Hat bulunamadı</Text>
          </View>
        </View>
      </View>
    );
  }

  const title = formatHeadSign(dir?.headSign) || `Hat ${line.code}`;
  const metaText = `${stopsCount} durak · ${dirCount} yön`;
  const statusTime = updatedAt
    ? fmtTime(updatedAt)
    : loading
      ? 'Güncelleniyor…'
      : 'Bağlanıyor…';
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/lines'));

  return (
    <View style={styles.root}>
      <View style={[styles.headerOverlay, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.breadcrumbWrap}>
          <Text style={styles.breadcrumb}>Nerede? Hat Detayı</Text>
        </View>
        <View style={styles.topbar}>
          <Pressable
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            onPress={goBack}
            accessibilityRole="button"
            accessibilityLabel="Geri"
          >
            <ChevronLeft size={22} color={TEXT} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.haritaBtn, pressed && styles.pressed]}
            onPress={() =>
              router.push({
                pathname: '/live-map',
                params: { code: line.code, direction: String(dirIdx) }
              })
            }
            accessibilityRole="button"
            accessibilityLabel="Canlı haritada aç"
          >
            <MapIcon size={15} color={MINT_BRIGHT} />
            <Text style={styles.haritaBtnText}>Harita</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.mapWrap}>
        <MapView
          ref={mapRef}
          style={styles.map}
          initialRegion={{
            latitude: 41.6771,
            longitude: 26.5557,
            latitudeDelta: 0.05,
            longitudeDelta: 0.05
          }}
          provider={mapProvider}
          customMapStyle={mapCustomStyle}
          mapType={mapType}
          userInterfaceStyle="dark"
          showsCompass={false}
          showsMyLocationButton={false}
          toolbarEnabled={false}
          onMapReady={() => setMapReady(true)}
          onRegionChangeComplete={(region) => setMapDelta(region.latitudeDelta)}
        >
          {pathCoords.length > 1 && (
            <>
              <Polyline
                coordinates={pathCoords}
                strokeColor="rgba(7, 13, 11, 0.85)"
                strokeWidth={8}
                lineCap="round"
                lineJoin="round"
              />
              <Polyline
                coordinates={pathCoords}
                strokeColor={color}
                strokeWidth={5}
                lineCap="round"
                lineJoin="round"
              />
            </>
          )}
          {routeArrows.map((arrow, idx) => (
            <Marker
              key={`dir_arrow_${dirIdx}_${idx}`}
              coordinate={{ latitude: arrow.lat, longitude: arrow.lon }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View
                collapsable={false}
                style={{ width: 16, height: 16, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: `${arrow.bearing}deg` }] }}
              >
                <Svg width={16} height={16} viewBox="0 0 24 24">
                  <Path
                    d="M12 3l7 10h-4v8h-6v-8H5z"
                    fill={color}
                    stroke="#FFFFFF"
                    strokeWidth={2.2}
                    strokeLinejoin="round"
                  />
                </Svg>
              </View>
            </Marker>
          ))}
          {routeLabelPoint && (
            <Marker
              key={`line_label_${dirIdx}_${line.code}`}
              coordinate={{ latitude: routeLabelPoint.lat, longitude: routeLabelPoint.lon }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View collapsable={false} style={[styles.mapLineLabel, { borderColor: color }]}>
                <Text style={styles.mapLineLabelText}>{line.code}</Text>
              </View>
            </Marker>
          )}
          {stops.map((stop, idx) => {
            const isEndpoint = idx === 0 || idx === stops.length - 1;
            if (isEndpoint) {
              return (
                <Marker
                  key={`stop_pin_${dirIdx}_${stop.id}_${idx}`}
                  coordinate={stop.mapPos}
                  anchor={{ x: 0.5, y: 0.2 }}
                  tracksViewChanges={false}
                >
                  <View collapsable={false} style={styles.mapStopPin}>
                    <View style={[styles.mapStopBadge, { borderColor: color }]}>
                      {idx === 0 ? (
                        <Bus size={14} color="#FFFFFF" />
                      ) : (
                        <Check size={14} color="#FFFFFF" strokeWidth={3} />
                      )}
                    </View>
                    <View style={styles.mapStopLabelWrap}>
                      <Text style={styles.mapStopLabel} numberOfLines={1}>
                        {stop.name}
                      </Text>
                    </View>
                  </View>
                </Marker>
              );
            }
            const next = stops[idx + 1];
            const prev = stops[idx - 1];
            const bearing = next
              ? getBearing(
                  stop.mapPos.latitude,
                  stop.mapPos.longitude,
                  next.mapPos.latitude,
                  next.mapPos.longitude
                )
              : prev
                ? getBearing(
                    prev.mapPos.latitude,
                    prev.mapPos.longitude,
                    stop.mapPos.latitude,
                    stop.mapPos.longitude
                  )
                : 0;
            return (
              <Marker
                key={`stop_badge_${dirIdx}_${stop.id}_${idx}`}
                coordinate={stop.mapPos}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
              >
                <View collapsable={false} style={[styles.mapStopBadgeSmall, { borderColor: color }]}>
                  <View style={{ transform: [{ rotate: `${bearing}deg` }] }}>
                    <ArrowUp size={11} color="#FFFFFF" strokeWidth={3} />
                  </View>
                </View>
              </Marker>
            );
          })}
          {mapBuses.map((bus, idx) => (
            <Marker
              key={`bus_${dirIdx}_${bus.busId || bus.plate || idx}_${idx}`}
              coordinate={{ latitude: Number(bus.lat), longitude: Number(bus.lng) }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View collapsable={false} style={[styles.busMarker, { backgroundColor: color, borderColor: BG }]}>
                <Bus size={11} color={ink} />
              </View>
            </Marker>
          ))}
          {liveLocation && (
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
                <View collapsable={false} style={styles.userPuck}>
                  <View style={styles.userPuckInner} />
                </View>
              </Marker>
            </>
          )}
        </MapView>
        <Animated.View
          style={[
            styles.recenterWrap,
            {
              bottom: expandedHeight + 14,
              transform: [{ translateY: sheetOffset }]
            }
          ]}
        >
          <Pressable
            style={({ pressed }) => [styles.recenterBtn, pressed && styles.pressed]}
            onPress={recenter}
            accessibilityRole="button"
            accessibilityLabel="Haritayı konumuma ortala"
          >
            <LocateFixed size={19} color={MINT_BRIGHT} />
          </Pressable>
        </Animated.View>
      </View>

      <Animated.View
        style={[
          styles.sheet,
          { height: expandedHeight, transform: [{ translateY: sheetOffset }] }
        ]}
      >
        <View {...panResponder.panHandlers}>
          <Pressable
            style={styles.handleHit}
            onPress={() => animateSheet(!compact)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={compact ? 'Alt kartı genişlet' : 'Alt kartı daralt'}
          >
            <View style={styles.handle} />
          </Pressable>

          <View style={styles.lineHeader}>
            <View style={[styles.badge, { backgroundColor: color }]}>
              <Text style={[styles.badgeText, { color: ink }]}>{line.code}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.lineTitle} numberOfLines={1}>
                {title}
              </Text>
              <Text style={styles.lineMeta}>{metaText}</Text>
            </View>
            <Pressable
              style={({ pressed }) => [styles.bookmarkBtn, pressed && styles.pressed]}
              onPress={toggleSaved}
              accessibilityRole="button"
              accessibilityState={{ selected: saved }}
              accessibilityLabel={saved ? 'Hattı kaydedilenlerden çıkar' : 'Hattı kaydet'}
            >
              <Bookmark
                size={18}
                color={saved ? MINT_BRIGHT : MUTED}
                fill={saved ? MINT_BRIGHT : 'transparent'}
              />
            </Pressable>
          </View>
        </View>

        {compact ? (
          <View {...panResponder.panHandlers}>
            <Pressable
              style={({ pressed }) => [styles.compactCard, pressed && styles.stopRowPressed]}
              onPress={() => animateSheet(false)}
              accessibilityRole="button"
              accessibilityLabel="Tüm durakları göster"
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.compactStatusRow}>
                  <View
                    style={[
                      styles.statusDot,
                      error && updatedAt == null && styles.statusDotWarn
                    ]}
                  />
                  <Text style={styles.compactActive}>{mapBuses.length} aktif araç</Text>
                  {updatedAt ? (
                    <Text style={styles.compactTime}>· {fmtTime(updatedAt)}</Text>
                  ) : null}
                </View>
                <Text style={styles.compactNearest} numberOfLines={1}>
                  {nearest
                    ? `En yakın: ${nearest.stop.name} · ${fmtDist(nearest.distance)}${
                        nearestArrival
                          ? ` · ${Math.max(
                              1,
                              Math.round(Number(nearestArrival.eta) || 0)
                            )} dk`
                          : ''
                      }`
                    : `${destOf(dir?.headSign)} Yönü · ${stopsCount} durak`}
                </Text>
              </View>
              <View style={styles.compactExpand}>
                <Text style={styles.compactExpandText}>Duraklar</Text>
                <ChevronUp size={16} color={MINT_BRIGHT} />
              </View>
            </Pressable>
          </View>
        ) : (
          <>
            {line.directions?.length > 1 && (
          <View style={styles.dirSwitch}>
            {line.directions.map((d, idx) => {
              const active = dirIdx === idx;
              return (
                <Pressable
                  key={`dir_${idx}`}
                  style={[styles.dirTab, active && styles.dirTabActive]}
                  onPress={() => changeDirection(idx)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${destOf(d.headSign)} yönü`}
                >
                  <Text
                    style={[styles.dirTabText, active && styles.dirTabTextActive]}
                    numberOfLines={1}
                  >
                    {destOf(d.headSign)} Yönü
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={styles.statusRow}>
          <View
            style={[styles.statusDot, error && updatedAt == null && styles.statusDotWarn]}
          />
          <Text style={styles.statusLabel}>{mapBuses.length} aktif araç</Text>
          <Text style={styles.statusTime} numberOfLines={1} accessibilityLiveRegion="polite">
            · {statusTime}
          </Text>
          <Pressable
            onPress={() => loadLive(false)}
            style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Canlı verileri yenile"
          >
            {loading ? (
              <ActivityIndicator size="small" color={MINT_BRIGHT} />
            ) : (
              <RefreshCw size={14} color={MINT_BRIGHT} />
            )}
            <Text style={styles.refreshBtnText}>Yenile</Text>
          </Pressable>
        </View>

        {error && updatedAt != null ? (
          <Text style={styles.inlineError}>{error}</Text>
        ) : null}

        <View style={styles.stopsHead}>
          <Text style={styles.stopsHeadTitle}>GÜZERGAH DURAKLARI</Text>
          <Text style={styles.stopsHeadCount}>{stopsCount} durak</Text>
        </View>

        <ScrollView
          style={styles.stopsScroll}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 12) + 16 }}
        >
          {error && updatedAt == null ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                onPress={() => loadLive(false)}
                style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Tekrar dene"
              >
                <Text style={styles.retryBtnText}>Tekrar dene</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.stopsCard}>
              {stops.map((stop, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === stops.length - 1;
                const isNearest = nearest?.idx === idx;
                const otherRoutes = (stop.routes || [])
                  .filter((routeCode) => routeCode !== line.code)
                  .slice(0, 3);
                const sub = isFirst
                  ? 'Başlangıç durağı'
                  : isLast
                    ? 'Son durak'
                    : otherRoutes.join(', ');
                const nearestSub =
                  isNearest && nearest ? `Size en yakın · ${fmtDist(nearest.distance)}` : null;
                const busSub =
                  isNearest && nearestArrival
                    ? `${String(nearestArrival.plateNumber || nearestArrival.plate || 'ETUS').trim()} · ${Math.max(
                        0,
                        Math.round(Number(nearestArrival.eta) || 0)
                      )} dk`
                    : null;
                return (
                  <Pressable
                    key={`${stop.id}_${idx}`}
                    style={({ pressed }) => [
                      styles.stopRow,
                      idx > 0 && styles.stopRowDivider,
                      pressed && styles.stopRowPressed
                    ]}
                    onPress={() =>
                      router.push({
                        pathname: '/live',
                        params: { stopId: String(stop.id) }
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`${stop.name}${nearestSub ? `, ${nearestSub}` : ''}`}
                  >
                    <View style={styles.stopMarkerCol}>
                      <View
                        style={[
                          styles.stopMarker,
                          isNearest && styles.stopMarkerNearest,
                          isFirst && !isNearest && { backgroundColor: color, borderColor: color },
                          !isFirst && !isNearest && { borderColor: color }
                        ]}
                      >
                        {isNearest ? <Bus size={11} color={BG} /> : null}
                      </View>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.stopName} numberOfLines={1}>
                        {stop.name}
                      </Text>
                      {isNearest && nearestSub ? (
                        <>
                          <Text style={styles.stopNearest} numberOfLines={1}>
                            {nearestSub}
                          </Text>
                          {busSub ? (
                            <Text style={styles.stopBus} numberOfLines={1}>
                              {busSub}
                            </Text>
                          ) : null}
                        </>
                      ) : sub ? (
                        <Text style={styles.stopSub} numberOfLines={1}>
                          {sub}
                        </Text>
                      ) : null}
                    </View>
                    <ChevronRight size={16} color={MUTED} />
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>
          </>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  pressed: { opacity: 0.82 },

  breadcrumbWrap: { paddingHorizontal: 16, alignItems: 'flex-start' },
  breadcrumb: {
    color: TEXT,
    fontSize: 12.5,
    fontWeight: '600',
    backgroundColor: 'rgba(7,13,11,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: 'hidden'
  },

  headerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10
  },

  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(7,13,11,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  haritaBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(7,13,11,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0
  },
  haritaBtnText: { color: TEXT, fontSize: 12.5, fontWeight: '700' },
  notFound: { flex: 1, color: TEXT, fontSize: 16, fontWeight: '700' },

  mapWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    backgroundColor: '#0D1311'
  },
  map: { flex: 1 },
  mapStopPin: { alignItems: 'center', justifyContent: 'center' },
  mapStopBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#1E2530',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapStopBadgeSmall: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#0F1626',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapLineLabel: {
    width: 52,
    height: 22,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapLineLabelText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.2
  },
  mapStopLabelWrap: {
    width: 150,
    alignItems: 'center',
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(7,13,11,0.86)'
  },
  mapStopLabel: { color: TEXT, fontSize: 10, fontWeight: '700', textAlign: 'center' },
  busMarker: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  userPuck: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(94,234,212,0.22)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  userPuckInner: {
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: BG
  },
  recenterWrap: {
    position: 'absolute',
    right: 14,
    zIndex: 12
  },
  recenterBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(7,13,11,0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center'
  },

  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: BG,
    paddingHorizontal: 16,
    paddingTop: 8,
    overflow: 'hidden',
    elevation: 18,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 }
  },
  handleHit: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingTop: 2,
    paddingBottom: 12
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.18)'
  },

  lineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14
  },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeText: { fontSize: 15, fontWeight: '900' },
  lineTitle: { color: TEXT, fontSize: 19, fontWeight: '800', lineHeight: 24, letterSpacing: -0.3 },
  lineMeta: { color: MUTED, fontSize: 12.5, fontWeight: '500', marginTop: 3 },
  bookmarkBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },

  dirSwitch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 46,
    padding: 3,
    borderRadius: 999,
    backgroundColor: '#0F1514',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    marginBottom: 12
  },
  dirTab: {
    flex: 1,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10
  },
  dirTabActive: {
    backgroundColor: '#1A2422',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)'
  },
  dirTabText: { color: MUTED, fontSize: 12.5, fontWeight: '700' },
  dirTabTextActive: { color: TEXT },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 4,
    minHeight: 38
  },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: LIVE_GREEN },
  statusDotWarn: { backgroundColor: '#FBBF24' },
  statusLabel: { color: TEXT, fontSize: 12.5, fontWeight: '700' },
  statusTime: { flex: 1, color: SUBTLE, fontSize: 12.5, fontWeight: '500' },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 4
  },
  refreshBtnText: { color: MINT_BRIGHT, fontSize: 12, fontWeight: '700' },
  inlineError: {
    color: '#FCA5A5',
    fontSize: 11.5,
    fontWeight: '600',
    paddingVertical: 4
  },

  compactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  compactStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compactActive: { color: TEXT, fontSize: 12.5, fontWeight: '700' },
  compactTime: { color: SUBTLE, fontSize: 12, fontWeight: '500' },
  compactNearest: { color: MUTED, fontSize: 12, fontWeight: '500', marginTop: 4 },
  compactExpand: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  compactExpandText: { color: MINT_BRIGHT, fontSize: 12, fontWeight: '700' },

  stopsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
    paddingTop: 6,
    paddingBottom: 10
  },
  stopsHeadTitle: { color: MUTED, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
  stopsHeadCount: { color: MUTED, fontSize: 12, fontWeight: '600' },

  stopsScroll: { flex: 1 },
  stopsCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD,
    overflow: 'hidden'
  },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 68,
    paddingHorizontal: 14,
    paddingVertical: 11
  },
  stopRowDivider: { borderTopWidth: 1, borderTopColor: DIVIDER },
  stopRowPressed: { backgroundColor: 'rgba(255,255,255,0.035)' },
  stopMarkerCol: { width: 22, alignItems: 'center', justifyContent: 'center' },
  stopMarker: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center'
  },
  stopMarkerNearest: { backgroundColor: LIVE_GREEN, borderColor: LIVE_GREEN },
  stopName: { color: TEXT, fontSize: 15, fontWeight: '700', lineHeight: 19 },
  stopSub: { color: MUTED, fontSize: 12, fontWeight: '500', marginTop: 3 },
  stopNearest: { color: MINT_BRIGHT, fontSize: 12, fontWeight: '600', marginTop: 3 },
  stopBus: { color: MINT_BRIGHT, fontSize: 12.5, fontWeight: '700', marginTop: 3 },

  errorBox: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 28,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  errorText: { color: MUTED, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  retryBtn: {
    minHeight: 42,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: MINT_BRIGHT,
    alignItems: 'center',
    justifyContent: 'center'
  },
  retryBtnText: { color: BG, fontSize: 12.5, fontWeight: '800' }
});
