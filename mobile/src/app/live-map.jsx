import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import {
  Search,
  Bus,
  RefreshCw,
  ArrowLeftRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  X,
  MapPin,
  Crosshair,
  Check
} from 'lucide-react-native';

import { OfflineBanner } from '../components/StateViews';
import HeadingCone from '../components/HeadingCone';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { etusLines, allStopsDB } from '../data/db';
import { getLineBuses, getNearestBus } from '../services/kentkart';
import { getLineColor, getLineInk } from '../lib/lineColors';
import {
  mergeOfficialEta,
  arrivalTimesForStop,
  haversineMeters
} from '../lib/liveEta';
import { buildDirectionArrows } from '../lib/routeArrows';
import { mapProvider, mapCustomStyle } from '../lib/mapStyle';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const LIVE_GREEN = '#22C55E';
const BG = '#0F1413';
const CARD = '#1B2120';
const INNER = '#222726';
const TEXT = '#E6ECE9';
const MUTED = '#8C9D9D';
const MINT_BRIGHT = '#5EEAD4';
const CARD_BORDER = 'rgba(255,255,255,0.06)';

const normalize = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');

const destOf = (headSign) => {
  const parts = String(headSign || '').split(' - ');
  return parts.length > 1 ? parts[parts.length - 1] : String(headSign || '');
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

const pointAlongPath = (path, fraction = 0.5) => {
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

const coord = (value) =>
  value === null || value === undefined || value === '' ? NaN : Number(value);

const ALL_STOPS = Object.values(allStopsDB).filter(
  (s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon)
);

const LINES = Object.values(etusLines).sort((a, b) => {
  const na = parseInt(a.code, 10) || 999;
  const nb = parseInt(b.code, 10) || 999;
  return na - nb || a.code.localeCompare(b.code, 'tr');
});

const findNearestStop = (pos) => {
  if (!pos) return null;
  let best = null;
  ALL_STOPS.forEach((stop) => {
    const distance = haversineMeters(pos.lat, pos.lon, stop.lat, stop.lon);
    if (!best || distance < best.distance) best = { stop, distance };
  });
  return best;
};

const lineServesStop = (line, stop) => {
  if (!line || !stop) return false;
  const targetName = normalize(stop.name);
  return (line.directions || []).some((dir) =>
    (dir.stopIds || []).some((id) => {
      const s = allStopsDB[id];
      return s && (String(s.id) === String(stop.id) || normalize(s.name) === targetName);
    })
  );
};

const findStopInDirection = (dir, stop) => {
  if (!dir || !stop) return null;
  const ids = dir.stopIds || [];
  const direct = ids.map((id) => allStopsDB[id]).find((s) => s && String(s.id) === String(stop.id));
  if (direct) return direct;
  const targetName = normalize(stop.name);
  return ids.map((id) => allStopsDB[id]).find((s) => s && normalize(s.name) === targetName) || null;
};

const nearestStopOnDirection = (dir, pos) => {
  if (!dir || !pos) return null;
  let best = null;
  (dir.stopIds || []).forEach((id) => {
    const stop = allStopsDB[id];
    if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) return;
    const distance = haversineMeters(pos.lat, pos.lon, stop.lat, stop.lon);
    if (!best || distance < best.distance) best = { stop, distance };
  });
  return best;
};

export default function LiveMapScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { liveLocation, requestLocation } = useApp();
  const initialCode =
    params.code && etusLines[String(params.code)] ? String(params.code) : null;
  const hasDirParam = params.direction === '0' || params.direction === '1';
  const initialStopId =
    params.stopId && allStopsDB[String(params.stopId)] ? String(params.stopId) : null;
  const [code, setCode] = useState(initialCode);
  const [dirIdx, setDirIdx] = useState(hasDirParam && params.direction === '1' ? 1 : 0);
  const [chosenStopId, setChosenStopId] = useState(initialStopId);
  const [stopPickerOpen, setStopPickerOpen] = useState(false);
  const [stopQuery, setStopQuery] = useState('');
  const [query, setQuery] = useState('');
  const [directionsData, setDirectionsData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapDelta, setMapDelta] = useState(0.06);
  const [sheetHeight, setSheetHeight] = useState(320);
  const [focusedBusKey, setFocusedBusKey] = useState(null);
  const offline = useNetworkStatus();
  const mapRef = useRef(null);
  const inFlightRef = useRef(false);
  const manualDirRef = useRef(Boolean(initialCode && hasDirParam));
  const autoPickedRef = useRef(false);
  const lastUserStopRef = useRef(null);
  const liveLocationRef = useRef(liveLocation);
  useEffect(() => {
    liveLocationRef.current = liveLocation;
  }, [liveLocation]);

  const userStop = useMemo(() => findNearestStop(liveLocation), [liveLocation]);
  const userStopId = userStop?.stop?.id || null;

  const line = code ? etusLines[code] : null;
  const dir = line?.directions?.[dirIdx] || line?.directions?.[0];
  const color = line ? getLineColor(line.code, line.color) : '#3B82F6';
  const inkColor = getLineInk(color);
  const dirDest = destOf(dir?.headSign) || 'Yön';

  const activeInfo =
    directionsData.find((d) => d.idx === dirIdx) || directionsData[0] || null;
  const mapDir = activeInfo?.dirData || dir;
  const mapPath = mapDir?.path;
  const pathCoords = useMemo(
    () => (mapPath || []).map(([lat, lon]) => ({ latitude: lat, longitude: lon })),
    [mapPath]
  );
  const mapBuses = activeInfo?.rawBuses || [];
  const upcoming = activeInfo?.buses || [];
  const nextBus = upcoming[0] || null;
  const activeStop = activeInfo?.stop || null;

  const filteredLines = useMemo(() => {
    const q = normalize(query.trim());
    let list = LINES;
    if (q) {
      list = LINES.filter(
        (l) =>
          normalize(l.code).includes(q) ||
          (l.directions || []).some((d) => normalize(d.headSign).includes(q))
      );
    }
    if (!userStop) return list;
    return [...list].sort((a, b) => {
      const sa = lineServesStop(a, userStop.stop) ? 0 : 1;
      const sb = lineServesStop(b, userStop.stop) ? 0 : 1;
      return sa - sb;
    });
  }, [query, userStop]);

  const loadArrivals = useCallback(
    async (silent = false) => {
      if (!code) return;
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const currentLine = etusLines[code];
        if (!currentLine) return;
        const loc = liveLocationRef.current;
        const chosenBase = chosenStopId ? allStopsDB[String(chosenStopId)] : null;
        const dirs = currentLine.directions || [];

        const infos = dirs.map((dirData, idx) => {
          if (chosenBase) {
            const matched = findStopInDirection(dirData, chosenBase);
            if (!matched) return { idx, dirData, skipped: true };
            const distance = loc
              ? haversineMeters(loc.lat, loc.lon, matched.lat, matched.lon)
              : null;
            return { idx, dirData, stop: matched, chosen: true, distance };
          }
          if (loc) {
            const near = nearestStopOnDirection(dirData, loc);
            if (near) {
              return {
                idx,
                dirData,
                stop: near.stop,
                chosen: false,
                distance: near.distance
              };
            }
          }
          return { idx, dirData, stop: null, chosen: false, distance: null };
        });

        const activeInfos = infos.filter((info) => !info.skipped);
        if (!activeInfos.length) throw new Error('no-stop');

        const results = await Promise.all(
          activeInfos.map(async (info) => {
            const lineBuses = await getLineBuses({ code, direction: info.idx });
            let nearBuses = [];
            if (info.stop) {
              try {
                const near = await getNearestBus({
                  stopId: info.stop.id,
                  lat: info.stop.lat,
                  lng: info.stop.lon
                });
                nearBuses = near.busList || [];
              } catch {
                // Resmi durak süresi alınamazsa güzergâh projeksiyonu kullanılır.
              }
            }
            const merged = mergeOfficialEta(lineBuses, nearBuses, code, info.idx);
            const buses = info.stop
              ? arrivalTimesForStop({
                  buses: merged,
                  path: info.dirData.path,
                  targetStop: info.stop,
                  stopCount: info.dirData.stopIds?.length || 20
                })
              : [];
            return { ...info, rawBuses: lineBuses, buses };
          })
        );

        setDirectionsData(results);

        if (!manualDirRef.current && !autoPickedRef.current && results.length > 0) {
          const best = [...results].sort((a, b) => {
            const ea = a.buses[0]?.eta;
            const eb = b.buses[0]?.eta;
            if (ea != null && eb != null) return ea - eb;
            if (ea != null) return -1;
            if (eb != null) return 1;
            return (a.distance ?? 1e9) - (b.distance ?? 1e9);
          })[0];
          autoPickedRef.current = true;
          if (best) setDirIdx(best.idx);
        }

        setUpdatedAt(Date.now());
        setError('');
      } catch (e) {
        if (!silent) {
          setError(
            e?.message === 'api-origin-missing'
              ? 'Canlı veri adresi tanımlı değil (EXPO_PUBLIC_API_ORIGIN).'
              : e?.message === 'no-stop'
                ? 'Seçilen durak bu hatta bulunamadı.'
                : 'Canlı veri alınamadı.'
          );
        }
      } finally {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [code, chosenStopId]
  );

  // Seçili hat için iki yönün durağa varış sürelerini yükle; 5 sn'de bir yenile.
  useEffect(() => {
    if (!code || !line || !isFocused) return undefined;
    const stopKey = `${userStopId || ''}|${chosenStopId || ''}`;
    if (lastUserStopRef.current !== stopKey) {
      lastUserStopRef.current = stopKey;
      manualDirRef.current = false;
      autoPickedRef.current = false;
    }
    setDirectionsData([]);
    setUpdatedAt(null);
    setError('');
    loadArrivals();
    const timer = setInterval(() => loadArrivals(true), 5000);
    return () => clearInterval(timer);
  }, [code, line, userStopId, chosenStopId, isFocused, loadArrivals]);

  const fitPath = useCallback(() => {
    if (!mapReady || !mapRef.current || pathCoords.length < 2) return;
    mapRef.current.fitToCoordinates(pathCoords, {
      edgePadding: {
        top: insets.top + 82,
        right: 30,
        bottom: sheetHeight + 24,
        left: 30
      },
      animated: true
    });
  }, [mapReady, pathCoords, insets.top, sheetHeight]);

  useEffect(() => {
    fitPath();
  }, [fitPath, dirIdx]);

  const tabs = directionsData.length
    ? directionsData.map((d) => ({ idx: d.idx, dirData: d.dirData, result: d }))
    : (line?.directions || []).map((dirData, idx) => ({ idx, dirData, result: null }));

  const pickerDir = activeInfo?.dirData || dir;
  const openStopPicker = () => {
    setStopQuery('');
    setStopPickerOpen(true);
  };
  const handlePickStop = (id) => {
    setStopPickerOpen(false);
    setStopQuery('');
    if (id === chosenStopId) return;
    manualDirRef.current = false;
    autoPickedRef.current = false;
    setDirectionsData([]);
    setUpdatedAt(null);
    setFocusedBusKey(null);
    setChosenStopId(id);
  };

  const pickerStopQuery = normalize(stopQuery.trim());
  const pickerStops = (() => {
    if (pickerDir) {
      const seenPickerStop = new Set();
      return (pickerDir.stopIds || [])
        .map((sid, idx) => {
          const stop = allStopsDB[sid];
          if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) return null;
          if (seenPickerStop.has(String(sid))) return null;
          seenPickerStop.add(String(sid));
          const distance = liveLocation
            ? haversineMeters(liveLocation.lat, liveLocation.lon, stop.lat, stop.lon)
            : null;
          return { id: String(sid), stop, order: idx + 1, distance };
        })
        .filter(Boolean)
        .filter((item) => !pickerStopQuery || normalize(item.stop.name).includes(pickerStopQuery));
    }
    const groups = new Map();
    ALL_STOPS.forEach((stop) => {
      const key = normalize(stop.name) || String(stop.id);
      const distance = liveLocation
        ? haversineMeters(liveLocation.lat, liveLocation.lon, stop.lat, stop.lon)
        : null;
      const prev = groups.get(key);
      if (!prev || (distance != null && (prev.distance == null || distance < prev.distance))) {
        groups.set(key, { id: String(stop.id), stop, order: 0, distance });
      }
    });
    return [...groups.values()]
      .filter((item) => !pickerStopQuery || normalize(item.stop.name).includes(pickerStopQuery))
      .sort((a, b) => {
        if (!pickerStopQuery) {
          if (a.distance != null && b.distance != null) return a.distance - b.distance;
          if ((a.distance != null) !== (b.distance != null)) return a.distance != null ? -1 : 1;
        }
        return a.stop.name.localeCompare(b.stop.name, 'tr');
      })
      .map((item, idx) => ({ ...item, order: idx + 1 }));
  })();
  const nearestPickerStop = liveLocation ? nearestStopOnDirection(pickerDir, liveLocation) : null;

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const stopPickerModal = (
      <Modal
        visible={stopPickerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setStopPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={styles.modalBackdropPress}
            onPress={() => setStopPickerOpen(false)}
            accessibilityLabel="Kapat"
          />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle}>Durak seç</Text>
                <Text style={styles.modalSub} numberOfLines={1}>
                  {line ? `${line.code} · ${destOf(pickerDir?.headSign) || dirDest}` : 'Tüm duraklar'}
                </Text>
              </View>
              <Pressable
                style={styles.modalClose}
                onPress={() => setStopPickerOpen(false)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Kapat"
              >
                <X size={18} color={colors.text} />
              </Pressable>
            </View>

            <View style={styles.modalSearch}>
              <Search size={16} color={colors.muted} />
              <TextInput
                style={styles.modalSearchInput}
                value={stopQuery}
                onChangeText={setStopQuery}
                placeholder="Durak ara…"
                placeholderTextColor={colors.muted}
                autoCorrect={false}
                autoCapitalize="none"
                accessibilityLabel="Durak ara"
              />
              {stopQuery.length > 0 ? (
                <Pressable
                  onPress={() => setStopQuery('')}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Aramayı temizle"
                >
                  <X size={15} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.pickerList}
            >
              <Pressable
                style={({ pressed }) => [
                  styles.pickerRow,
                  !chosenStopId && styles.pickerRowActive,
                  pressed && styles.rowPressed
                ]}
                onPress={() => handlePickStop(null)}
                accessibilityRole="button"
                accessibilityState={{ selected: !chosenStopId }}
                accessibilityLabel="Konumuma en yakın durak"
              >
                <View style={[styles.pickerOrder, styles.pickerOrderNearest]}>
                  <LocateFixed size={15} color="#93C5FD" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.pickerName}>Konumuma en yakın durak</Text>
                  {nearestPickerStop?.distance != null ? (
                    <Text style={styles.pickerSub}>
                      {fmtDist(nearestPickerStop.distance)} uzakta
                    </Text>
                  ) : null}
                </View>
                {!chosenStopId ? <Check size={17} color="#86EFAC" /> : null}
              </Pressable>

              {pickerStops.map(({ id, stop: s, order, distance }) => {
                const selected = chosenStopId === id;
                return (
                  <Pressable
                    key={`${id}_${order}`}
                    style={({ pressed }) => [
                      styles.pickerRow,
                      selected && styles.pickerRowActive,
                      pressed && styles.rowPressed
                    ]}
                    onPress={() => handlePickStop(id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${s.name}${
                      distance != null ? `, ${Math.round(distance)} metre` : ''
                    }`}
                  >
                    <View style={styles.pickerOrder}>
                      <Text style={styles.pickerOrderText}>{order}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.pickerName} numberOfLines={1}>
                        {s.name}
                      </Text>
                      {distance != null ? (
                        <Text style={styles.pickerSub}>{fmtDist(distance)} uzakta</Text>
                      ) : null}
                    </View>
                    {selected ? <Check size={17} color="#86EFAC" /> : null}
                  </Pressable>
                );
              })}

              {pickerStops.length === 0 ? (
                <Text style={styles.pickerEmpty}>Durak bulunamadı.</Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
  );

  if (!code || !line) {
    const chosenStop = chosenStopId ? allStopsDB[String(chosenStopId)] || null : null;
    const activePickerStop = chosenStop || userStop?.stop || null;
    const activePickerDistance =
      activePickerStop && liveLocation
        ? haversineMeters(liveLocation.lat, liveLocation.lon, activePickerStop.lat, activePickerStop.lon)
        : userStop?.distance ?? null;
    const passingLines = activePickerStop
      ? filteredLines.filter((l) => lineServesStop(l, activePickerStop))
      : [];
    const otherLines = filteredLines.filter((l) => !passingLines.includes(l));
    const chooseLine = (l) => {
      manualDirRef.current = false;
      autoPickedRef.current = false;
      if (chosenStopId && chosenStop && !lineServesStop(l, chosenStop)) {
        setChosenStopId(null);
      }
      setStopPickerOpen(false);
      setStopQuery('');
      setDirectionsData([]);
      setUpdatedAt(null);
      setFocusedBusKey(null);
      setDirIdx(0);
      setCode(l.code);
    };
    const renderDest = (l) => destOf(l.directions?.[0]?.headSign) || `Hat ${l.code}`;

    return (
      <View style={styles.root}>
        <View style={[styles.pickerTop, { paddingTop: insets.top + 8 }]}>
          <Pressable
            style={({ pressed }) => [styles.mapBackBtn, pressed && styles.pressed]}
            onPress={goBack}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Geri"
          >
            <ChevronLeft size={22} color={TEXT} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.mapChangeBtn, pressed && styles.pressed]}
            onPress={openStopPicker}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Durak değiştir"
          >
            <MapPin size={15} color={MINT_BRIGHT} />
            <Text style={styles.mapChangeText}>Durak değiştir</Text>
          </Pressable>
        </View>

        <ScrollView
          style={styles.flexScroll}
          contentContainerStyle={[styles.pickerContent, { paddingBottom: insets.bottom + 28 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.pickerEyebrow}>
            {activePickerStop
              ? `${chosenStop ? 'SEÇİLİ DURAK' : 'BULUNDUĞUN DURAK'}${
                  activePickerDistance != null
                    ? ` · ${fmtDist(activePickerDistance).toLocaleUpperCase('tr')}`
                    : ''
                }`
              : 'KONUM GEREKLİ'}
          </Text>
          <Text style={styles.pickerTitle} numberOfLines={2}>
            {activePickerStop ? activePickerStop.name : 'Durağını seç'}
          </Text>
          <Text style={styles.pickerSubtitle}>Canlı konum ve varış süresi için bir hat seç.</Text>

          {!activePickerStop ? (
            <View style={styles.pickerPromptBtns}>
              <Pressable
                onPress={() => requestLocation()}
                style={({ pressed }) => [styles.promptPrimary, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Konumumu kullan"
              >
                <Crosshair size={15} color={BG} />
                <Text style={styles.promptPrimaryText}>Konumumu Kullan</Text>
              </Pressable>
              <Pressable
                onPress={openStopPicker}
                style={({ pressed }) => [styles.promptSecondary, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Durak seç"
              >
                <MapPin size={15} color={TEXT} />
                <Text style={styles.promptSecondaryText}>Durak Seç</Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.pickerSearch}>
            <Search size={18} color={MUTED} />
            <TextInput
              style={styles.pickerSearchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Hat kodu veya yön ara..."
              placeholderTextColor={MUTED}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel="Hat ara"
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={8}
                style={styles.clearBtn}
                accessibilityRole="button"
                accessibilityLabel="Aramayı temizle"
              >
                <X size={15} color={MUTED} />
              </Pressable>
            ) : null}
          </View>

          {filteredLines.length === 0 ? (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Bus size={22} color={MUTED} />
              </View>
              <Text style={styles.emptyTitle}>Hat bulunamadı</Text>
              <Text style={styles.emptySub}>
                “{query.trim()}” için bir hat veya yön bulamadık. Farklı bir kod ya da yön adı
                dene.
              </Text>
              <Pressable
                onPress={() => setQuery('')}
                style={({ pressed }) => [styles.emptyBtn, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Aramayı temizle"
              >
                <X size={15} color={BG} />
                <Text style={styles.emptyBtnText}>Aramayı temizle</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {passingLines.length > 0 ? (
                <>
                  <View style={styles.pickerSectionRow}>
                    <Text style={styles.pickerSectionTitle}>DURAĞINDAN GEÇENLER</Text>
                    <View style={styles.pickerLive}>
                      <View
                        style={[
                          styles.pickerLiveDot,
                          { backgroundColor: offline ? '#FBBF24' : LIVE_GREEN }
                        ]}
                      />
                      <Text
                        style={[
                          styles.pickerLiveText,
                          offline && { color: '#FBBF24' }
                        ]}
                      >
                        {offline ? 'Çevrimdışı' : 'Canlı'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.passingGrid}>
                    {passingLines.map((l) => {
                      const lineColor = getLineColor(l.code, l.color);
                      const dest = renderDest(l);
                      return (
                        <Pressable
                          key={l.code}
                          style={({ pressed }) => [styles.passingCard, pressed && styles.pressed]}
                          onPress={() => chooseLine(l)}
                          accessibilityRole="button"
                          accessibilityLabel={`${l.code} hattı, ${dest}`}
                        >
                          <View style={styles.passingTop}>
                            <View style={[styles.passingBadge, { backgroundColor: lineColor }]}>
                              <Text
                                style={[styles.passingBadgeText, { color: getLineInk(lineColor) }]}
                              >
                                {l.code}
                              </Text>
                            </View>
                            <ChevronRight size={16} color={MUTED} />
                          </View>
                          <Text style={styles.passingDest} numberOfLines={2}>
                            {dest}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {otherLines.length > 0 ? (
                <>
                  <View style={styles.pickerSectionRow}>
                    <Text style={styles.pickerSectionTitle}>
                      {activePickerStop ? 'DİĞER HATLAR' : 'TÜM HATLAR'}
                    </Text>
                    <Text style={styles.pickerCount}>{otherLines.length} hat</Text>
                  </View>
                  <View style={styles.otherList}>
                    {otherLines.map((l, idx) => {
                      const lineColor = getLineColor(l.code, l.color);
                      const dest = renderDest(l);
                      return (
                        <Pressable
                          key={l.code}
                          style={({ pressed }) => [
                            styles.otherRow,
                            idx > 0 && styles.otherRowDivider,
                            pressed && styles.pressed
                          ]}
                          onPress={() => chooseLine(l)}
                          accessibilityRole="button"
                          accessibilityLabel={`${l.code} hattı, ${dest}`}
                        >
                          <View style={[styles.otherBadge, { backgroundColor: lineColor }]}>
                            <Text style={[styles.otherBadgeText, { color: getLineInk(lineColor) }]}>
                              {l.code}
                            </Text>
                          </View>
                          <Text style={styles.otherTitle} numberOfLines={1}>
                            {dest}
                          </Text>
                          <ChevronRight size={16} color={MUTED} />
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}
            </>
          )}
        </ScrollView>
        {stopPickerModal}
      </View>
    );
  }

  const mapStops = (mapDir?.stopIds || [])
    .map((id) => allStopsDB[id])
    .filter((s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon));
  const selectedStopId = activeStop?.id != null ? String(activeStop.id) : null;
  const selectedStopName = activeStop?.name ? normalize(activeStop.name) : '';
  const labelPoint = pointAlongPath(mapDir?.path || [], 0.5);
  const routeArrows = buildDirectionArrows(mapDir?.path || []);
  const showLocationPrompt = !liveLocation && !chosenStopId;
  const resetLine = () => {
    setFocusedBusKey(null);
    setChosenStopId(null);
    setStopPickerOpen(false);
    setStopQuery('');
    setCode(null);
  };

  const focusBus = (bus, key) => {
    const lat = coord(bus.lat);
    const lng = coord(bus.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setFocusedBusKey(key);
    mapRef.current?.animateToRegion(
      {
        latitude: lat,
        longitude: lng,
        latitudeDelta: 0.016,
        longitudeDelta: 0.016
      },
      450
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.mapWrap}>
        <MapView
          ref={mapRef}
          style={styles.map}
          initialRegion={{
            latitude: 41.6771,
            longitude: 26.5557,
            latitudeDelta: 0.06,
            longitudeDelta: 0.06
          }}
          provider={mapProvider}
          customMapStyle={mapCustomStyle}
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
                  <ArrowUp size={10} color={inkColor} strokeWidth={3.2} />
                </View>
              </View>
            </Marker>
          ))}
          {mapStops.map((stop, idx) => {
            if (
              selectedStopId &&
              (String(stop.id) === selectedStopId || normalize(stop.name) === selectedStopName)
            ) {
              return null;
            }
            const isEndpoint = idx === 0 || idx === mapStops.length - 1;
            return (
              <Marker
                key={`stop_${String(stop.id)}_${idx}`}
                coordinate={{ latitude: stop.lat, longitude: stop.lon }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
              >
                <View collapsable={false} style={styles.mapStopDotWrap}>
                  <View
                    collapsable={false}
                    style={
                      isEndpoint
                        ? [styles.mapStopDotEnd, { backgroundColor: color }]
                        : [styles.mapStopDotRing, { borderColor: color }]
                    }
                  />
                </View>
              </Marker>
            );
          })}
          {activeStop && Number.isFinite(Number(activeStop.lat)) && Number.isFinite(Number(activeStop.lon)) && (
            <Marker
              coordinate={{ latitude: Number(activeStop.lat), longitude: Number(activeStop.lon) }}
              anchor={{ x: 0.5, y: 44 / 60 }}
              tracksViewChanges={false}
            >
              <View collapsable={false} style={styles.mapSelectedStop}>
                <View collapsable={false} style={styles.mapSelectedPills}>
                  {nextBus ? (
                    <View collapsable={false} style={styles.mapEtaPill}>
                      <Bus size={11} color={BG} strokeWidth={2.4} />
                      <Text style={styles.mapEtaPillText}>
                        {nextBus.eta <= 0 ? '<1' : nextBus.eta} dk
                      </Text>
                    </View>
                  ) : null}
                  <View collapsable={false} style={styles.mapSelectedLabelWrap}>
                    <Text style={styles.mapSelectedLabel} numberOfLines={1}>
                      {activeStop.name}
                    </Text>
                  </View>
                </View>
                <View collapsable={false} style={styles.mapSelectedHalo}>
                  <View collapsable={false} style={styles.mapSelectedCore} />
                </View>
              </View>
            </Marker>
          )}
          {labelPoint && (
            <Marker
              coordinate={{ latitude: labelPoint.lat, longitude: labelPoint.lon }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View collapsable={false} style={[styles.mapLineLabel, { backgroundColor: color }]}>
                <Text style={[styles.mapLineLabelText, { color: inkColor }]}>{line.code}</Text>
              </View>
            </Marker>
          )}
          {mapBuses.map((bus, idx) => {
            const lat = coord(bus.lat);
            const lng = coord(bus.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            return (
              <Marker
                key={`bus_${bus.busId || idx}`}
                coordinate={{ latitude: lat, longitude: lng }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
              >
                <View collapsable={false} style={styles.busMarkerWrap}>
                  <View collapsable={false} style={styles.busMarker} />
                </View>
              </Marker>
            );
          })}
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

        <View style={[styles.mapTop, { top: insets.top + 8 }]} pointerEvents="box-none">
          <Pressable
            style={({ pressed }) => [styles.mapBackBtn, pressed && styles.pressed]}
            onPress={goBack}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Geri"
          >
            <ChevronLeft size={22} color={TEXT} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.mapChangeBtn, pressed && styles.pressed]}
            onPress={resetLine}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Hat değiştir"
          >
            <ArrowLeftRight size={15} color={MINT_BRIGHT} />
            <Text style={styles.mapChangeText}>Hat değiştir</Text>
          </Pressable>
        </View>

        {offline ? (
          <View style={[styles.offlineMapWrap, { top: insets.top + 56 }]}>
            <OfflineBanner text="Çevrimdışısın — canlı araçlar güncellenmiyor." />
          </View>
        ) : null}

        <Pressable
          style={({ pressed }) => [
            styles.fitBtn,
            { bottom: sheetHeight + 14 },
            pressed && styles.pressed
          ]}
          onPress={fitPath}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Güzergahı haritaya sığdır"
        >
          <LocateFixed size={18} color={MINT_BRIGHT} />
        </Pressable>
      </View>

      <View
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.height);
          if (next > 0 && next !== sheetHeight) setSheetHeight(next);
        }}
      >
        <View style={styles.handleHit}>
          <View style={styles.handle} />
        </View>

        {showLocationPrompt ? (
          <View style={styles.promptCard}>
            <View style={styles.promptRow}>
              <View style={[styles.sheetBadge, { backgroundColor: color }]}>
                <Text style={[styles.sheetBadgeText, { color: inkColor }]}>{line.code}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.stopEyebrow}>KONUM GEREKLİ</Text>
                <Text style={styles.stopName} numberOfLines={2}>
                  Konumunu kullan veya durak seç
                </Text>
              </View>
            </View>
            <Text style={styles.promptSub}>
              {line.code} hattının seçtiğin durağa kaç dakikada geleceğini görmek için konumunu
              aç ya da listeden bir durak seç.
            </Text>
            <View style={styles.promptBtns}>
              <Pressable
                onPress={() => requestLocation()}
                style={({ pressed }) => [styles.promptPrimary, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Konumumu kullan"
              >
                <Crosshair size={15} color={BG} />
                <Text style={styles.promptPrimaryText}>Konumumu Kullan</Text>
              </Pressable>
              <Pressable
                onPress={openStopPicker}
                style={({ pressed }) => [styles.promptSecondary, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Durak seç"
              >
                <MapPin size={15} color={TEXT} />
                <Text style={styles.promptSecondaryText}>Durak Seç</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <View style={styles.stopHeadRow}>
              <View style={[styles.sheetBadge, { backgroundColor: color }]}>
                <Text style={[styles.sheetBadgeText, { color: inkColor }]}>{line.code}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.stopEyebrow}>
                  {activeInfo?.chosen || chosenStopId ? 'SEÇİLİ DURAK' : 'KONUMUNA EN YAKIN DURAK'}
                </Text>
                <Text style={styles.stopName} numberOfLines={2}>
                  {activeStop?.name || dirDest}
                </Text>
              </View>
              <Pressable
                style={({ pressed }) => [styles.changeTextBtn, pressed && styles.pressed]}
                onPress={openStopPicker}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Durak değiştir"
              >
                <Text style={styles.changeTextBtnLabel}>Değiştir</Text>
              </Pressable>
            </View>

            {tabs.length > 1 && (
              <View style={styles.dirRow} accessibilityRole="tablist">
                {tabs.map(({ idx, dirData, result }) => {
                  const active = dirIdx === idx;
                  const dest = destOf(dirData?.headSign) || `Yön ${idx + 1}`;
                  const eta = result?.buses?.[0]?.eta;
                  return (
                    <Pressable
                      key={`dir_${idx}`}
                      style={({ pressed }) => [
                        styles.dirBtn,
                        active && styles.dirBtnActive,
                        pressed && styles.pressed
                      ]}
                      onPress={() => {
                        manualDirRef.current = true;
                        setFocusedBusKey(null);
                        setDirIdx(idx);
                      }}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`Yön: ${dest}. ${
                        eta != null ? `${eta} dakika` : 'yaklaşan araç yok'
                      }`}
                    >
                      <Text
                        style={[styles.dirText, active && styles.dirTextActive]}
                        numberOfLines={1}
                      >
                        {dest} Yönü
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {error && directionsData.length > 0 ? (
              <Text style={styles.inlineError}>{error}</Text>
            ) : null}

            {loading && directionsData.length === 0 ? (
              <View style={styles.vehicleCard}>
                <View style={styles.vehicleRow}>
                  <ActivityIndicator size="small" color={MUTED} />
                  <Text style={styles.vehicleEmptySub}>Araçlar aranıyor…</Text>
                </View>
              </View>
            ) : error && directionsData.length === 0 ? (
              <Pressable
                style={({ pressed }) => [styles.vehicleCard, pressed && styles.pressed]}
                onPress={() => loadArrivals()}
                accessibilityRole="button"
                accessibilityLabel="Tekrar dene"
              >
                <View style={styles.vehicleRow}>
                  <View style={styles.vehicleIconBox}>
                    <Bus size={17} color={MUTED} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.vehicleEmptyTitle}>Canlı verilere ulaşılamadı</Text>
                    <Text style={styles.vehicleEmptySub}>Tekrar dene</Text>
                  </View>
                </View>
              </Pressable>
            ) : upcoming.length > 0 ? (
              <View style={styles.vehicleCard}>
                {upcoming.slice(0, 3).map((bus, idx) => {
                  const key = `bus_${bus.busId || bus.plateNumber || idx}`;
                  const focused = focusedBusKey === key;
                  const plate = bus.plateNumber || bus.plate || 'ETUS aracı';
                  const isFirst = idx === 0;
                  const title = isFirst
                    ? bus.stopsLeft == null
                      ? 'Yaklaşıyor'
                      : bus.stopsLeft <= 0
                        ? 'Durakta'
                        : `Yaklaşıyor · ${bus.stopsLeft} durak`
                    : bus.stopsLeft != null
                      ? `${bus.stopsLeft} durak ötede`
                      : 'Yaklaşıyor';
                  return (
                    <Pressable
                      key={key}
                      style={({ pressed }) => [
                        styles.vehicleRow,
                        idx > 0 && styles.vehicleRowDivider,
                        focused && styles.vehicleRowFocused,
                        pressed && styles.pressed
                      ]}
                      onPress={() => focusBus(bus, key)}
                      accessibilityRole="button"
                      accessibilityLabel={`${plate}, ${bus.eta} dakika, ${title}. Haritada odakla`}
                    >
                      <View
                        style={[
                          styles.vehicleIconCircle,
                          isFirst ? styles.vehicleIconCircleNext : styles.vehicleIconCircleIdle
                        ]}
                      >
                        <Bus size={17} color={isFirst ? LIVE_GREEN : MUTED} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.vehicleTitle} numberOfLines={1}>
                          {title}
                        </Text>
                        <Text style={styles.vehicleEmptySub} numberOfLines={1}>
                          {plate}
                        </Text>
                      </View>
                      {isFirst ? (
                        <View style={styles.vehicleEtaNextWrap}>
                          <Text style={styles.vehicleEtaNext}>
                            {bus.eta <= 0 ? '<1' : bus.eta}
                          </Text>
                          <Text style={styles.vehicleEtaNextUnit}>dk</Text>
                        </View>
                      ) : (
                        <Text style={styles.vehicleEta}>
                          {bus.eta <= 0 ? '<1' : bus.eta} dk
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ) : (liveLocation || chosenStopId) && activeInfo?.stop && updatedAt ? (
              <View style={styles.vehicleCard}>
                <View style={styles.vehicleRow}>
                  <View style={styles.vehicleIconBox}>
                    <Bus size={17} color={MUTED} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.vehicleEmptyTitle}>Yaklaşan canlı araç yok</Text>
                    <Text style={styles.vehicleEmptySub}>5 sn’de bir otomatik yenilenir</Text>
                  </View>
                  <Text style={styles.vehicleEmptyDash}>—</Text>
                </View>
              </View>
            ) : null}
          </>
        )}

        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: offline ? '#FBBF24' : LIVE_GREEN }]} />
          <Text style={styles.statusLabel}>{offline ? 'Çevrimdışı' : 'Canlı'}</Text>
          <Text style={styles.statusTime} numberOfLines={1} accessibilityLiveRegion="polite">
            ·{' '}
            {updatedAt
              ? fmtTime(updatedAt)
              : loading
                ? 'Güncelleniyor…'
                : 'Bağlanıyor…'}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}
            onPress={() => loadArrivals()}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Canlı varış sürelerini yenile"
          >
            {loading ? (
              <ActivityIndicator size="small" color={MINT_BRIGHT} />
            ) : (
              <RefreshCw size={14} color={MINT_BRIGHT} />
            )}
            <Text style={styles.refreshBtnText}>Yenile</Text>
          </Pressable>
        </View>
      </View>

      {stopPickerModal}
    </View>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  pressed: { opacity: 0.82 },
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.085)',
    borderColor: 'rgba(255,255,255,0.14)'
  },

  // Hat seçme ekranı
  flexScroll: { flex: 1 },
  pickerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 10
  },
  pickerContent: { paddingHorizontal: 16, paddingTop: 6 },
  pickerEyebrow: {
    color: MINT_BRIGHT,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7
  },
  pickerTitle: {
    color: TEXT,
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: -0.4,
    lineHeight: 29,
    marginTop: 3
  },
  pickerSubtitle: { color: MUTED, fontSize: 12.5, fontWeight: '500', marginTop: 4 },
  pickerPromptBtns: { flexDirection: 'row', gap: 8, marginTop: 12 },
  pickerSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    marginTop: 16,
    paddingLeft: 14,
    paddingRight: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  pickerSearchInput: {
    flex: 1,
    color: TEXT,
    fontSize: 13.5,
    fontWeight: '500',
    paddingVertical: 0
  },
  pickerSectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 18,
    marginBottom: 10
  },
  pickerSectionTitle: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7
  },
  pickerLive: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pickerLiveDot: { width: 6, height: 6, borderRadius: 3 },
  pickerLiveText: { color: LIVE_GREEN, fontSize: 11.5, fontWeight: '700' },
  pickerCount: { color: MUTED, fontSize: 11.5, fontWeight: '600' },
  passingGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  passingCard: {
    width: '48.3%',
    minHeight: 84,
    padding: 12,
    borderRadius: 16,
    backgroundColor: CARD,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    justifyContent: 'space-between'
  },
  passingTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  passingBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center'
  },
  passingBadgeText: { fontSize: 12, fontWeight: '900' },
  passingDest: {
    color: TEXT,
    fontSize: 13.5,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 10
  },
  otherList: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD,
    overflow: 'hidden'
  },
  otherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 9
  },
  otherRowDivider: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.055)' },
  otherBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  otherBadgeText: { fontSize: 11.5, fontWeight: '900' },
  otherTitle: { flex: 1, color: TEXT, fontSize: 14, fontWeight: '700' },

  // Konum / durak bağlamı
  contextCard: {
    marginHorizontal: 14,
    marginBottom: 10,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)',
    gap: 10
  },
  contextRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  contextIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  contextIconReady: { backgroundColor: 'rgba(34,197,94,0.14)' },
  contextIconWait: { backgroundColor: 'rgba(96,165,250,0.12)' },
  contextEyebrow: {
    color: colors.muted,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.8
  },
  contextTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 2 },
  contextSub: { color: colors.muted, fontSize: 11.5, lineHeight: 16, marginTop: 2 },
  contextBtn: {
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.text,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  contextBtnText: { color: colors.bg, fontSize: 12.5, fontWeight: '800' },
  contextBtnOutline: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.05)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  contextBtnOutlineText: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
  locationBtnRow: { flexDirection: 'row', gap: 8 },
  locationBtnFlex: { flex: 1 },

  // Hat seçimi
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 52,
    marginHorizontal: 14,
    paddingLeft: 14,
    paddingRight: 8,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.045)'
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600', paddingVertical: 0 },
  clearBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)'
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 8
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8
  },
  countPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  countText: { color: colors.muted, fontSize: 10.5, fontWeight: '800' },
  list: { paddingHorizontal: 14, gap: 8 },
  lineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 66,
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  badge: {
    minWidth: 48,
    height: 40,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeText: { fontSize: 13.5, fontWeight: '900' },
  lineTitle: { color: colors.text, fontSize: 14.5, fontWeight: '700' },
  lineSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  lineSubServes: { color: '#86EFAC', fontWeight: '700' },
  chevCircle: {
    width: 32,
    height: 32,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  empty: { alignItems: 'center', paddingTop: 26, paddingBottom: 16, paddingHorizontal: 10 },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10
  },
  emptyTitle: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  emptySub: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 280
  },
  emptyBtn: {
    marginTop: 14,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: colors.text,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  emptyBtnText: { color: colors.bg, fontSize: 12.5, fontWeight: '800' },
  suggestLabel: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginTop: 18,
    marginBottom: 8
  },
  suggestRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  suggestChip: {
    minHeight: 44,
    minWidth: 58,
    paddingHorizontal: 14,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.border
  },
  suggestChipText: { color: colors.text, fontSize: 13, fontWeight: '800' },

  // Seçili hat — harita odaklı canlı araç görünümü
  mapWrap: {
    flex: 1,
    backgroundColor: '#0B0F0E',
    overflow: 'hidden'
  },
  map: { flex: 1 },
  mapTop: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 12
  },
  mapBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(15,20,19,0.86)',
    borderWidth: 1,
    borderColor: CARD_BORDER,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapChangeBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(15,20,19,0.86)',
    borderWidth: 1,
    borderColor: CARD_BORDER,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  mapChangeText: { color: TEXT, fontSize: 12.5, fontWeight: '700' },
  offlineMapWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 12
  },
  fitBtn: {
    position: 'absolute',
    right: 16,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15,20,19,0.88)',
    borderWidth: 1,
    borderColor: CARD_BORDER,
    zIndex: 12
  },
  mapArrow: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapStopDotWrap: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  mapStopDotRing: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    backgroundColor: BG
  },
  mapStopDotEnd: { width: 15, height: 15, borderRadius: 7.5 },
  mapSelectedStop: { width: 280, height: 60, alignItems: 'center' },
  mapSelectedPills: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  mapSelectedLabelWrap: {
    height: 24,
    maxWidth: 150,
    paddingHorizontal: 9,
    borderRadius: 8,
    backgroundColor: 'rgba(15,20,19,0.9)',
    justifyContent: 'center'
  },
  mapSelectedLabel: { color: MINT_BRIGHT, fontSize: 12, fontWeight: '700' },
  mapEtaPill: {
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: LIVE_GREEN,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  mapEtaPillText: { color: BG, fontSize: 11.5, fontWeight: '800' },
  mapSelectedHalo: {
    position: 'absolute',
    top: 28,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(94,234,212,0.24)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapSelectedCore: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: MINT_BRIGHT,
    borderWidth: 2.5,
    borderColor: BG
  },
  mapLineLabel: { width: 52, height: 26, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  mapLineLabelText: { fontSize: 13, fontWeight: '900' },
  busMarkerWrap: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  busMarker: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: LIVE_GREEN,
    borderWidth: 2,
    borderColor: BG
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

  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: BG,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 16,
    paddingTop: 8,
    zIndex: 20,
    elevation: 18,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 }
  },
  handleHit: { alignItems: 'center', paddingTop: 2, paddingBottom: 10 },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  sheetBadge: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  sheetBadgeText: { fontSize: 16, fontWeight: '900' },
  stopHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  stopEyebrow: { color: MUTED, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8 },
  stopName: { color: TEXT, fontSize: 19, fontWeight: '800', lineHeight: 23, letterSpacing: -0.2, marginTop: 2 },
  changeTextBtn: { paddingVertical: 6, paddingLeft: 8 },
  changeTextBtnLabel: { color: MINT_BRIGHT, fontSize: 13, fontWeight: '700' },

  dirRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 46,
    padding: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: 1,
    borderColor: CARD_BORDER,
    marginBottom: 12
  },
  dirBtn: {
    flex: 1,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10
  },
  dirBtnActive: { backgroundColor: '#262B2A' },
  dirText: { color: MUTED, fontSize: 12.5, fontWeight: '700' },
  dirTextActive: { color: TEXT, fontWeight: '800' },
  inlineError: { color: '#FCA5A5', fontSize: 11.5, fontWeight: '600', paddingBottom: 6 },

  vehicleCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD,
    overflow: 'hidden'
  },
  vehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    paddingHorizontal: 14,
    paddingVertical: 12
  },
  vehicleRowDivider: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.055)' },
  vehicleRowFocused: { backgroundColor: 'rgba(255,255,255,0.04)' },
  vehicleIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: INNER,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  vehicleIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  vehicleIconCircleNext: { backgroundColor: 'rgba(34,197,94,0.16)' },
  vehicleIconCircleIdle: { backgroundColor: INNER },
  vehicleTitle: { color: TEXT, fontSize: 15, fontWeight: '700' },
  vehicleEmptyTitle: { color: TEXT, fontSize: 15, fontWeight: '700' },
  vehicleEmptySub: { color: MUTED, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  vehicleEmptyDash: { color: MUTED, fontSize: 20, fontWeight: '600' },
  vehicleEta: { color: TEXT, fontSize: 13.5, fontWeight: '700' },
  vehicleEtaNextWrap: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  vehicleEtaNext: { color: LIVE_GREEN, fontSize: 23, fontWeight: '800', lineHeight: 26 },
  vehicleEtaNextUnit: { color: LIVE_GREEN, fontSize: 11.5, fontWeight: '800' },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingTop: 10,
    paddingBottom: 2
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusLabel: { color: TEXT, fontSize: 12, fontWeight: '700' },
  statusTime: { flex: 1, color: MUTED, fontSize: 12, fontWeight: '500' },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingLeft: 10
  },
  refreshBtnText: { color: MINT_BRIGHT, fontSize: 12, fontWeight: '700' },

  promptCard: { gap: 10, paddingBottom: 4 },
  promptRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  promptSub: { color: MUTED, fontSize: 12.5, lineHeight: 18 },
  promptBtns: { flexDirection: 'row', gap: 8, marginTop: 2 },
  promptPrimary: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    backgroundColor: MINT_BRIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  promptPrimaryText: { color: BG, fontSize: 12.5, fontWeight: '800' },
  promptSecondary: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  promptSecondaryText: { color: TEXT, fontSize: 12.5, fontWeight: '700' },

  // Durak seçici
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalBackdropPress: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  modalSheet: {
    maxHeight: '80%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 14
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10
  },
  modalTitle: { color: colors.text, fontSize: 19, fontWeight: '800' },
  modalSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  modalClose: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  modalSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    paddingHorizontal: 13,
    marginBottom: 8
  },
  modalSearchInput: { flex: 1, color: colors.text, fontSize: 14.5, paddingVertical: 0 },
  pickerList: { paddingBottom: 8 },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle
  },
  pickerRowActive: { backgroundColor: 'rgba(34,197,94,0.08)' },
  pickerOrder: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    flexShrink: 0
  },
  pickerOrderNearest: { backgroundColor: 'rgba(96,165,250,0.12)' },
  pickerOrderText: { color: colors.muted, fontSize: 11, fontWeight: '800' },
  pickerName: { color: colors.text, fontSize: 14, fontWeight: '600' },
  pickerSub: { color: colors.muted, fontSize: 11, fontWeight: '500', marginTop: 2 },
  pickerEmpty: { color: colors.muted, fontSize: 13, textAlign: 'center', paddingVertical: 28 }
});
