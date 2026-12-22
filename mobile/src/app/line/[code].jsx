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
import MapView, { Marker, Polyline } from '../../components/MapView';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowUp,
  Bookmark,
  Bus,
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  Navigation,
  RefreshCw,
  X
} from 'lucide-react-native';

import { etusLines, allStopsDB } from '../../data/db';
import HeadingCone from '../../components/HeadingCone';
import { getLineColor, getLineInk } from '../../lib/lineColors';
import { arrivalTimesForStop, haversineMeters, mergeOfficialEta } from '../../lib/liveEta';
import { buildDirectionArrows } from '../../lib/routeArrows';
import { getLineBuses, getNearestBus } from '../../services/kentkart';
import { useApp } from '../../state/AppContext';

const BG = '#0F1413';
const CARD = '#171D1C';
const CARD_BORDER = 'rgba(255,255,255,0.06)';
const TEXT = '#E6ECE9';
const SUBTLE = '#BCC9C6';
const MUTED = '#8C9D9D';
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

// Çizgi etiketi için geometri yardımcıları.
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
  const [selectedStopIdx, setSelectedStopIdx] = useState(null);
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
    186 + Math.max(insets.bottom, 10)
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
  const routeArrows = useMemo(() => buildDirectionArrows(dir?.path || []), [dir]);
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
  const selectedStop = selectedStopIdx != null ? stops[selectedStopIdx] || null : null;
  const selectedStopDistance =
    selectedStop && liveLocation
      ? haversineMeters(liveLocation.lat, liveLocation.lon, selectedStop.lat, selectedStop.lon)
      : null;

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
        top: insets.top + 64,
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
    setSelectedStopIdx(null);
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

  const selectedArrival = useMemo(() => {
    if (!line || !dir || !selectedStop) return null;
    const arrivals = arrivalTimesForStop({
      buses,
      path: dir.path,
      targetStop: selectedStop,
      stopCount: stopsCount || 20
    });
    return arrivals[0] || null;
  }, [line, dir, selectedStop, buses, stopsCount]);

  if (!line) {
    return (
      <View style={styles.root}>
        <View style={{ paddingTop: insets.top + 8 }}>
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

  const selectStopOnMap = (idx) => {
    setSelectedStopIdx((prev) => (prev === idx ? null : idx));
  };
  const clearSelectedStop = () => setSelectedStopIdx(null);

  const goWalkToStop = (stop) => {
    if (!stop) return;
    router.push({
      pathname: '/walk',
      params: {
        lat: String(stop.lat),
        lon: String(stop.lon),
        name: stop.name || 'Durak',
        line: String(line.code),
        color: String(color),
        head: String(dir?.headSign || ''),
        stopId: String(stop.id)
      }
    });
  };

  const goStopBoard = (stop) => {
    if (!stop) return;
    router.push({ pathname: '/live', params: { stopId: String(stop.id) } });
  };

  const selectedOtherRoutes = selectedStop
    ? (selectedStop.routes || []).filter((routeCode) => routeCode !== line.code).slice(0, 4)
    : [];
  const selectedMetaParts = [];
  if (selectedStopDistance != null) selectedMetaParts.push(`Size ${fmtDist(selectedStopDistance)}`);
  if (selectedArrival) {
    const eta = Math.max(0, Math.round(Number(selectedArrival.eta) || 0));
    const stopsLeft = Number(selectedArrival.stopsLeft) || 0;
    selectedMetaParts.push(stopsLeft ? `${eta} dk · ${stopsLeft} durak` : `${eta} dk`);
  } else if (updatedAt != null && mapBuses.length === 0) {
    selectedMetaParts.push('Canlı araç yok');
  }

  return (
    <View style={styles.root}>
      <View style={[styles.headerOverlay, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topbar}>
          <Pressable
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            onPress={goBack}
            accessibilityRole="button"
            accessibilityLabel="Geri"
          >
            <ChevronLeft size={22} color={TEXT} />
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
          onMapReady={() => setMapReady(true)}
          onPress={clearSelectedStop}
          onRegionChangeComplete={(region) => setMapDelta(region.latitudeDelta)}
        >
          {pathCoords.length > 1 && (
            <>
              <Polyline
                coordinates={pathCoords}
                strokeColor="rgba(15, 20, 19, 0.85)"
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
                style={[styles.mapArrow, { backgroundColor: color, borderColor: BG }]}
              >
                <View style={{ transform: [{ rotate: `${arrow.bearing}deg` }] }}>
                  <ArrowUp size={10} color={ink} strokeWidth={3.2} />
                </View>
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
              <View collapsable={false} style={[styles.mapLineLabel, { backgroundColor: color }]}>
                <Text style={[styles.mapLineLabelText, { color: ink }]}>{line.code}</Text>
              </View>
            </Marker>
          )}
          {stops.map((stop, idx) => {
            const isEndpoint = idx === 0 || idx === stops.length - 1;
            const isSelected = selectedStopIdx === idx;
            if (isSelected) {
              return (
                <Marker
                  key={`stop_sel_${dirIdx}_${stop.id}_${idx}`}
                  coordinate={stop.mapPos}
                  anchor={{ x: 0.5, y: 0.5 }}
                  onPress={() => selectStopOnMap(idx)}
                >
                  <View collapsable={false} style={styles.mapStopSelectedWrap}>
                    <View
                      collapsable={false}
                      style={[styles.mapStopSelectedHalo, { backgroundColor: color }]}
                    />
                    <View
                      collapsable={false}
                      style={[
                        styles.mapStopSelectedCore,
                        { backgroundColor: color, borderColor: BG }
                      ]}
                    />
                  </View>
                </Marker>
              );
            }
            if (isEndpoint) {
              const isStart = idx === 0;
              return (
                <Marker
                  key={`stop_pin_${dirIdx}_${stop.id}_${idx}`}
                  coordinate={stop.mapPos}
                  anchor={{ x: 0.5, y: 0.5 }}
                  tracksViewChanges={false}
                  onPress={() => selectStopOnMap(idx)}
                >
                  <View collapsable={false} style={styles.mapEndpoint}>
                    <View
                      collapsable={false}
                      style={[styles.mapEndpointDot, { backgroundColor: color, borderColor: BG }]}
                    />
                    <View
                      collapsable={false}
                      style={[
                        styles.mapEndpointLabelWrap,
                        isStart ? styles.mapEndpointLabelLeft : styles.mapEndpointLabelRight
                      ]}
                    >
                      <Text style={styles.mapEndpointLabel} numberOfLines={1}>
                        {stop.name}
                      </Text>
                    </View>
                  </View>
                </Marker>
              );
            }
            return (
              <Marker
                key={`stop_dot_${dirIdx}_${stop.id}_${idx}`}
                coordinate={stop.mapPos}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
                onPress={() => selectStopOnMap(idx)}
              >
                <View collapsable={false} style={styles.mapStopDotWrap}>
                  <View
                    collapsable={false}
                    style={[styles.mapStopDot, { borderColor: color }]}
                  />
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
        {!selectedStop && (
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
        )}

        {selectedStop && (
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.stopCardWrap,
              {
                bottom: expandedHeight + 14,
                transform: [{ translateY: sheetOffset }]
              }
            ]}
          >
            <View style={styles.stopCard}>
              <View style={styles.stopCardTop}>
                <View style={[styles.stopCardDot, { backgroundColor: color }]} />
                <Text style={styles.stopCardTitle} numberOfLines={1}>
                  {selectedStop.name}
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.stopCardClose, pressed && styles.pressed]}
                  onPress={clearSelectedStop}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Durak seçimini kapat"
                >
                  <X size={16} color={MUTED} />
                </Pressable>
              </View>
              {selectedMetaParts.length > 0 ? (
                <Text style={styles.stopCardMeta} numberOfLines={1}>
                  {selectedMetaParts.join(' · ')}
                </Text>
              ) : null}
              {selectedOtherRoutes.length > 0 ? (
                <Text style={styles.stopCardOther} numberOfLines={1}>
                  Diğer hatlar: {selectedOtherRoutes.join(' · ')}
                </Text>
              ) : null}
              <View style={styles.stopCardActions}>
                <Pressable
                  style={({ pressed }) => [
                    styles.stopCardBtn,
                    styles.stopCardBtnPrimary,
                    pressed && styles.pressed
                  ]}
                  onPress={() => goWalkToStop(selectedStop)}
                  accessibilityRole="button"
                  accessibilityLabel={`${selectedStop.name} durağına yürüyerek git`}
                >
                  <Navigation size={14} color={BG} />
                  <Text style={styles.stopCardBtnPrimaryText}>Durağa git</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.stopCardBtn, pressed && styles.pressed]}
                  onPress={() => goStopBoard(selectedStop)}
                  accessibilityRole="button"
                  accessibilityLabel={`${selectedStop.name} canlı varış panosu`}
                >
                  <Bus size={14} color={TEXT} />
                  <Text style={styles.stopCardBtnText}>Nerede?</Text>
                </Pressable>
              </View>
            </View>
          </Animated.View>
        )}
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
                color={saved ? color : SUBTLE}
                fill={saved ? color : 'transparent'}
              />
            </Pressable>
          </View>
        </View>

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

        {!compact ? (
          <>
        {nearest ? (
          <Pressable
            style={({ pressed }) => [styles.nearestWalkBtn, pressed && styles.pressed]}
            onPress={() => goWalkToStop(nearest.stop)}
            accessibilityRole="button"
            accessibilityLabel={`En yakın durağa git: ${nearest.stop.name}, ${fmtDist(nearest.distance)}`}
          >
            <View style={styles.nearestWalkIcon}>
              <Navigation size={13} color={BG} />
            </View>
            <Text style={styles.nearestWalkText} numberOfLines={1}>
              En yakın durağa git
            </Text>
            <Text style={styles.nearestWalkSub} numberOfLines={1}>
              {nearest.stop.name} · {fmtDist(nearest.distance)}
            </Text>
          </Pressable>
        ) : null}
        <View style={styles.stopsHead}>
          <Text style={styles.stopsHeadTitle}>GÜZERGAH DURAKLARI</Text>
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
                const isSelected = selectedStopIdx === idx;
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
                      isSelected && styles.stopRowSelected,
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
                      {!isFirst ? (
                        <View
                          style={[
                            styles.stopLine,
                            styles.stopLineTop,
                            { backgroundColor: color }
                          ]}
                        />
                      ) : null}
                      {!isLast ? (
                        <View
                          style={[
                            styles.stopLine,
                            styles.stopLineBottom,
                            { backgroundColor: color }
                          ]}
                        />
                      ) : null}
                      <View
                        style={[
                          styles.stopMarker,
                          isSelected
                            ? [styles.stopMarkerSelected, { borderColor: color }]
                            : isNearest
                              ? styles.stopMarkerNearest
                              : isFirst || isLast
                                ? [styles.stopMarkerEndpoint, { backgroundColor: color }]
                                : [styles.stopMarkerRegular, { borderColor: color }]
                        ]}
                      >
                        {isSelected ? (
                          <View style={[styles.stopMarkerSelectedCore, { backgroundColor: color }]} />
                        ) : isNearest ? (
                          <View style={styles.stopMarkerCore} />
                        ) : null}
                      </View>
                    </View>
                    <View style={styles.stopTextWrap}>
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
                    <View style={styles.stopChevron}>
                      <ChevronRight size={16} color={MUTED} />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>
          </>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  pressed: { opacity: 0.82 },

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
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(15,20,19,0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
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
  mapArrow: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapStopDotWrap: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  mapStopDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    backgroundColor: 'rgba(15,20,19,0.95)'
  },
  mapStopSelectedWrap: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  mapStopSelectedHalo: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 17,
    opacity: 0.24
  },
  mapStopSelectedCore: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 2.5
  },
  mapEndpoint: { width: 260, height: 28, alignItems: 'center', justifyContent: 'center' },
  mapEndpointDot: { width: 15, height: 15, borderRadius: 7.5, borderWidth: 2.5 },
  mapEndpointLabelWrap: {
    position: 'absolute',
    top: 2,
    height: 24,
    maxWidth: 118,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: 'rgba(15,20,19,0.9)',
    justifyContent: 'center'
  },
  mapEndpointLabelLeft: { right: 140 },
  mapEndpointLabelRight: { left: 140 },
  mapEndpointLabel: { color: TEXT, fontSize: 11.5, fontWeight: '700' },
  mapLineLabel: {
    width: 52,
    height: 24,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapLineLabelText: { fontSize: 12.5, fontWeight: '900' },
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
    backgroundColor: 'rgba(15,20,19,0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },

  stopCardWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 15
  },
  stopCard: {
    borderRadius: 18,
    backgroundColor: 'rgba(23,29,28,0.97)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 12,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10
  },
  stopCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9
  },
  stopCardDot: { width: 9, height: 9, borderRadius: 5, flexShrink: 0 },
  stopCardTitle: {
    flex: 1,
    minWidth: 0,
    color: TEXT,
    fontSize: 15,
    fontWeight: '800'
  },
  stopCardClose: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    flexShrink: 0
  },
  stopCardMeta: {
    color: MINT_BRIGHT,
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 5
  },
  stopCardOther: {
    color: MUTED,
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 3
  },
  stopCardActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 11
  },
  stopCardBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)'
  },
  stopCardBtnPrimary: {
    backgroundColor: MINT_BRIGHT,
    borderColor: 'transparent'
  },
  stopCardBtnPrimaryText: { color: BG, fontSize: 13, fontWeight: '800' },
  stopCardBtnText: { color: TEXT, fontSize: 13, fontWeight: '700' },

  nearestWalkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(94,234,212,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.24)',
    marginBottom: 4
  },
  nearestWalkIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: MINT_BRIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  nearestWalkText: { color: TEXT, fontSize: 13, fontWeight: '800' },
  nearestWalkSub: {
    flex: 1,
    color: MUTED,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'right'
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
    backgroundColor: CARD,
    borderWidth: 1,
    borderColor: CARD_BORDER,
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
  statusLabel: { color: SUBTLE, fontSize: 12.5, fontWeight: '600' },
  statusTime: { flex: 1, color: MUTED, fontSize: 12.5, fontWeight: '500' },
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

  stopsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 2,
    paddingTop: 8,
    paddingBottom: 10
  },
  stopsHeadTitle: { color: MUTED, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },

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
    alignItems: 'stretch',
    gap: 11,
    minHeight: 66,
    paddingHorizontal: 14
  },
  stopRowPressed: { backgroundColor: 'rgba(255,255,255,0.035)' },
  stopRowSelected: { backgroundColor: 'rgba(94,234,212,0.07)' },
  stopMarkerCol: { width: 22, alignItems: 'center', justifyContent: 'center' },
  stopLine: { position: 'absolute', left: 10, width: 2, opacity: 0.55 },
  stopLineTop: { top: 0, height: '50%' },
  stopLineBottom: { bottom: 0, height: '50%' },
  stopMarker: { alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  stopMarkerRegular: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    backgroundColor: CARD
  },
  stopMarkerEndpoint: { width: 12, height: 12, borderRadius: 6 },
  stopMarkerNearest: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(94,234,212,0.24)'
  },
  stopMarkerCore: { width: 9, height: 9, borderRadius: 5, backgroundColor: MINT_BRIGHT },
  stopMarkerSelected: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    backgroundColor: CARD
  },
  stopMarkerSelectedCore: { width: 8, height: 8, borderRadius: 4 },
  stopTextWrap: { flex: 1, minWidth: 0, justifyContent: 'center', paddingVertical: 11 },
  stopChevron: { justifyContent: 'center' },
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
