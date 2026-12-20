import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import {
  Search,
  Bus,
  RefreshCw,
  ArrowLeftRight,
  ChevronRight,
  LocateFixed,
  X,
  MapPin,
  Crosshair,
  Check
} from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { OfflineBanner, ErrorState, SkeletonList } from '../components/StateViews';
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
import { mapProvider, mapCustomStyle } from '../lib/mapStyle';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const LIVE_GREEN = '#22C55E';
const SUGGESTED_CODES = ['5B', '1A', '3A', '7A'];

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
  const secondBus = upcoming[1] || null;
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
      edgePadding: { top: 36, right: 36, bottom: 36, left: 36 },
      animated: true
    });
  }, [mapReady, pathCoords]);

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
  const seenPickerStop = new Set();
  const pickerStops = (pickerDir?.stopIds || [])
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
  const nearestPickerStop = liveLocation ? nearestStopOnDirection(pickerDir, liveLocation) : null;

  if (!code || !line) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Canlı Harita" subtitle="ARAÇ KONUMLARI · KENTKART" />

        <View style={styles.contextCard}>
          <View style={styles.contextRow}>
            <View
              style={[
                styles.contextIcon,
                userStop ? styles.contextIconReady : styles.contextIconWait
              ]}
            >
              {userStop ? (
                <MapPin size={19} color="#86EFAC" />
              ) : (
                <Crosshair size={19} color="#93C5FD" />
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.contextEyebrow}>
                {userStop ? 'BULUNDUĞUN DURAK' : 'KONUM GEREKLİ'}
              </Text>
              <Text style={styles.contextTitle} numberOfLines={1}>
                {userStop ? userStop.stop.name : 'Durağına varış süresini gör'}
              </Text>
              <Text style={styles.contextSub} numberOfLines={2}>
                {userStop
                  ? `${fmtDist(userStop.distance)} uzakta · Hattı seç, kaç dakikada geleceğini gör`
                  : 'Konumunu kullan; seçtiğin hattın bulunduğun durağa kaç dakikada geleceğini hesaplayalım.'}
              </Text>
            </View>
          </View>
          {!userStop ? (
            <Pressable
              onPress={() => requestLocation()}
              style={({ pressed }) => [styles.contextBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Konumumu kullan"
            >
              <Crosshair size={15} color={colors.bg} />
              <Text style={styles.contextBtnText}>Konumumu Kullan</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.searchWrap}>
          <Search size={18} color={colors.muted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Hat kodu veya yön ara…"
            placeholderTextColor={colors.muted}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            selectionColor="#93C5FD"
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
              <X size={15} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <Text style={styles.sectionTitle}>HATLAR</Text>
          <View style={styles.countPill}>
            <Text style={styles.countText}>{filteredLines.length}</Text>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {filteredLines.length === 0 ? (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Bus size={22} color={colors.muted} />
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
                <X size={15} color={colors.bg} />
                <Text style={styles.emptyBtnText}>Aramayı temizle</Text>
              </Pressable>
              <Text style={styles.suggestLabel}>Hızlı seç</Text>
              <View style={styles.suggestRow}>
                {SUGGESTED_CODES.filter((c) => etusLines[c]).map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setQuery(c)}
                    style={({ pressed }) => [styles.suggestChip, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${c} hattını ara`}
                  >
                    <Text style={styles.suggestChipText}>{c}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            filteredLines.map((l) => {
              const lineColor = getLineColor(l.code, l.color);
              const dest = destOf(l.directions?.[0]?.headSign) || `Hat ${l.code}`;
              const serves = userStop ? lineServesStop(l, userStop.stop) : false;
              return (
                <Pressable
                  key={l.code}
                  style={({ pressed }) => [styles.lineCard, pressed && styles.rowPressed]}
                  onPress={() => {
                    manualDirRef.current = false;
                    autoPickedRef.current = false;
                    setChosenStopId(null);
                    setStopPickerOpen(false);
                    setStopQuery('');
                    setDirectionsData([]);
                    setUpdatedAt(null);
                    setFocusedBusKey(null);
                    setDirIdx(0);
                    setCode(l.code);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${l.code} hattı, ${dest}.${
                    serves ? ' Bulunduğun duraktan geçiyor.' : ''
                  } Canlı varış süresi`}
                >
                  <View style={[styles.badge, { backgroundColor: lineColor }]}>
                    <Text style={[styles.badgeText, { color: getLineInk(lineColor) }]}>
                      {l.code}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.lineTitle} numberOfLines={1}>
                      {dest}
                    </Text>
                    <Text
                      style={[styles.lineSub, serves && styles.lineSubServes]}
                      numberOfLines={1}
                    >
                      {serves
                        ? 'Durağından geçiyor · Canlı ETA'
                        : `${l.directions?.length || 1} yön · Canlı ETA`}
                    </Text>
                  </View>
                  <View style={styles.chevCircle}>
                    <ChevronRight size={17} color={colors.muted} />
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </View>
    );
  }

  const mapStatusText =
    loading && updatedAt == null
      ? 'Araçlar aranıyor…'
      : mapBuses.length > 0
        ? `${mapBuses.length} araç canlı`
        : updatedAt
          ? 'Canlı araç yok'
          : 'Bağlanıyor…';
  const mapDotColor = mapBuses.length > 0 ? LIVE_GREEN : offline || error ? '#FBBF24' : colors.dim;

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
      <ScreenHeader
        title={`${line.code} · Canlı`}
        subtitle="ARAÇ KONUMLARI · KENTKART"
        right={
          <Pressable
            style={({ pressed }) => [styles.changeBtn, pressed && styles.pressed]}
            onPress={() => {
              setFocusedBusKey(null);
              setChosenStopId(null);
              setStopPickerOpen(false);
              setStopQuery('');
              setCode(null);
            }}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Hat değiştir"
          >
            <Text style={styles.changeBtnText}>Hat değiştir</Text>
          </Pressable>
        }
      />

      {offline ? (
        <View style={styles.offlineWrap}>
          <OfflineBanner text="Çevrimdışısın — canlı araçlar güncellenmiyor." />
        </View>
      ) : null}

      {!liveLocation && !chosenStopId ? (
        <View style={styles.locationCard}>
          <View style={styles.contextRow}>
            <View style={[styles.contextIcon, styles.contextIconWait]}>
              <Crosshair size={19} color="#93C5FD" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.contextEyebrow}>DURAĞINA KAÇ DAKİKADA?</Text>
              <Text style={styles.contextTitle}>Konumunu kullan veya durak seç</Text>
              <Text style={styles.contextSub}>
                {line.code} hattının seçtiğin durağa kaç dakikada geleceğini görmek için konumunu
                aç ya da listeden bir durak seç.
              </Text>
            </View>
          </View>
          <View style={styles.locationBtnRow}>
            <Pressable
              onPress={() => requestLocation()}
              style={({ pressed }) => [styles.contextBtn, styles.locationBtnFlex, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Konumumu kullan"
            >
              <Crosshair size={15} color={colors.bg} />
              <Text style={styles.contextBtnText}>Konumumu Kullan</Text>
            </Pressable>
            <Pressable
              onPress={openStopPicker}
              style={({ pressed }) => [styles.contextBtnOutline, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Durak seç"
            >
              <MapPin size={15} color={colors.text} />
              <Text style={styles.contextBtnOutlineText}>Durak Seç</Text>
            </Pressable>
          </View>
        </View>
      ) : activeInfo && activeStop ? (
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={[styles.badgeLg, { backgroundColor: color }]}>
              <Text style={[styles.badgeLgText, { color: inkColor }]}>{line.code}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.heroDest} numberOfLines={1}>
                {destOf(activeInfo.dirData?.headSign) || dirDest}
              </Text>
              <Text style={styles.heroStop} numberOfLines={1}>
                {nextBus ? `${nextBus.stopsLeft} durak ötede` : 'Varış süresi'}
              </Text>
            </View>
            <View style={styles.heroEtaBox}>
              {nextBus ? (
                <>
                  <Text style={styles.heroEtaNum}>{nextBus.eta}</Text>
                  <Text style={styles.heroEtaUnit}>dk</Text>
                </>
              ) : loading && !updatedAt ? (
                <ActivityIndicator size="small" color={colors.muted} />
              ) : (
                <Text style={styles.heroEtaNone}>—</Text>
              )}
            </View>
          </View>

          <Pressable
            style={({ pressed }) => [styles.stopButton, pressed && styles.rowPressed]}
            onPress={openStopPicker}
            accessibilityRole="button"
            accessibilityLabel={`Durak değiştir. Şu anki durak ${activeStop.name}`}
          >
            <View style={styles.stopButtonIcon}>
              <MapPin size={15} color="#93C5FD" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.stopButtonLabel}>
                {activeInfo.chosen ? 'SEÇİLİ DURAK' : 'KONUMUNA EN YAKIN DURAK'}
              </Text>
              <Text style={styles.stopButtonName} numberOfLines={1}>
                {activeStop.name}
                {activeInfo.distance != null ? ` · ${fmtDist(activeInfo.distance)}` : ''}
              </Text>
            </View>
            <Text style={styles.stopButtonAction}>Değiştir</Text>
            <ChevronRight size={16} color={colors.muted} />
          </Pressable>

          <Text style={styles.heroMeta} numberOfLines={2}>
            {nextBus
              ? `${nextBus.plate ? `${nextBus.plate} · ` : ''}${
                  secondBus ? `Sonraki araç ${secondBus.eta} dk` : 'Başka yaklaşan araç yok'
                }`
              : loading
                ? 'Durağa varış süresi hesaplanıyor…'
                : updatedAt
                  ? 'Bu durağa yaklaşan canlı araç görünmüyor.'
                  : 'Bağlanıyor…'}
          </Text>
        </View>
      ) : (
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={[styles.badgeLg, { backgroundColor: color }]}>
              <Text style={[styles.badgeLgText, { color: inkColor }]}>{line.code}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.heroDest} numberOfLines={1}>
                {dirDest}
              </Text>
              <Text style={styles.heroStop} numberOfLines={1}>
                {error ? 'Canlı veriye ulaşılamadı' : 'Durağa varış hesaplanıyor…'}
              </Text>
            </View>
            {loading ? <ActivityIndicator size="small" color={colors.muted} /> : null}
          </View>
        </View>
      )}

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
                <ArrowLeftRight size={14} color={active ? colors.text : colors.muted} />
                <Text
                  style={[styles.dirText, active && styles.dirTextActive]}
                  numberOfLines={1}
                >
                  {dest}
                </Text>
                <Text
                  style={[styles.dirEta, active && styles.dirEtaActive]}
                  numberOfLines={1}
                >
                  {eta != null ? `${eta} dk` : result ? '—' : '…'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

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
                strokeColor="rgba(15, 23, 42, 0.85)"
                strokeWidth={7}
                lineCap="round"
                lineJoin="round"
              />
              <Polyline
                coordinates={pathCoords}
                strokeColor={color}
                strokeWidth={4}
                lineCap="round"
                lineJoin="round"
              />
            </>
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
                <View collapsable={false} style={[styles.busMarker, { backgroundColor: color }]}>
                  <Bus size={13} color={inkColor} />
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

        <View style={styles.mapPill} pointerEvents="none" accessibilityLabel={mapStatusText}>
          <View style={[styles.mapDot, { backgroundColor: mapDotColor }]} />
          <Text style={styles.mapPillText} numberOfLines={1}>
            {mapStatusText}
          </Text>
        </View>

        <Pressable
          style={({ pressed }) => [styles.fitBtn, pressed && styles.pressed]}
          onPress={fitPath}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Güzergahı haritaya sığdır"
        >
          <LocateFixed size={18} color={colors.text} />
        </Pressable>
      </View>

      <View style={styles.statusRow}>
        <View style={[styles.statusDot, { backgroundColor: offline ? '#FBBF24' : LIVE_GREEN }]} />
        <Text style={styles.statusLabel}>{offline ? 'Çevrimdışı' : 'Canlı'}</Text>
        <Text style={styles.statusTime} numberOfLines={1} accessibilityLiveRegion="polite">
          {updatedAt
            ? `Son güncelleme ${fmtTime(updatedAt)}`
            : loading
              ? 'Veriler getiriliyor…'
              : 'Bağlanıyor…'}
        </Text>
        <Pressable
          style={({ pressed }) => [styles.refreshBtn, pressed && styles.refreshBtnPressed]}
          onPress={() => loadArrivals()}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Canlı varış sürelerini yenile"
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.muted} />
          ) : (
            <RefreshCw size={16} color={colors.muted} />
          )}
        </Pressable>
      </View>

      {error && directionsData.length > 0 ? (
        <Text style={styles.inlineError}>{error}</Text>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.busList, { paddingBottom: insets.bottom + 24 }]}
        refreshControl={
          <RefreshControl
            refreshing={loading && directionsData.length > 0 && updatedAt != null}
            onRefresh={() => loadArrivals()}
            tintColor={colors.muted}
            colors={[colors.muted]}
          />
        }
      >
        {loading && directionsData.length === 0 ? (
          <SkeletonList count={2} />
        ) : error && directionsData.length === 0 ? (
          <ErrorState message={error} onRetry={() => loadArrivals()} />
        ) : upcoming.length > 0 ? (
          <>
            <View style={styles.listHead}>
              <Text style={styles.sectionTitle}>YAKLAŞAN ARAÇLAR</Text>
              <View style={styles.countPill}>
                <Text style={styles.countText}>{upcoming.length}</Text>
              </View>
            </View>
            {upcoming.map((bus, idx) => {
              const key = `bus_${bus.busId || bus.plateNumber || idx}`;
              const focused = focusedBusKey === key;
              const plate = bus.plateNumber || bus.plate || 'ETUS aracı';
              return (
                <Pressable
                  key={key}
                  style={({ pressed }) => [
                    styles.busRow,
                    focused && styles.busRowFocused,
                    pressed && styles.rowPressed
                  ]}
                  onPress={() => focusBus(bus, key)}
                  accessibilityRole="button"
                  accessibilityLabel={`${plate}, ${bus.eta} dakika, ${bus.stopsLeft} durak ötede. Haritada odakla`}
                >
                  <View style={[styles.busIcon, { backgroundColor: color }]}>
                    <Bus size={17} color={inkColor} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.busPlate} numberOfLines={1}>
                      {plate}
                    </Text>
                    <Text style={styles.busSub} numberOfLines={1}>
                      {bus.stopsLeft} durak ötede
                    </Text>
                  </View>
                  <View style={styles.etaChip}>
                    <Text style={styles.etaText}>{bus.eta} dk</Text>
                  </View>
                </Pressable>
              );
            })}
          </>
        ) : (liveLocation || chosenStopId) && activeInfo?.stop && !error && updatedAt ? (
          <View style={styles.noBusRow}>
            <View style={styles.noBusIcon}>
              <Bus size={18} color={colors.muted} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.noBusTitle}>Yaklaşan canlı araç yok</Text>
              <Text style={styles.noBusSub}>Liste 5 saniyede bir otomatik güncellenir.</Text>
            </View>
          </View>
        ) : null}
      </ScrollView>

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
                  {line.code} · {destOf(pickerDir?.headSign) || dirDest}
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
                    accessibilityLabel={`${s.name}${distance != null ? `, ${Math.round(distance)} metre` : ''}`}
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  pressed: { opacity: 0.82 },
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.085)',
    borderColor: 'rgba(255,255,255,0.14)'
  },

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

  // Seçili hat — ETA odaklı
  changeBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  changeBtnText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },
  offlineWrap: { paddingHorizontal: 14, paddingBottom: 8 },
  locationCard: {
    marginHorizontal: 14,
    marginBottom: 8,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)',
    gap: 10
  },
  heroCard: {
    marginHorizontal: 14,
    marginBottom: 8,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.045)'
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  badgeLg: {
    minWidth: 54,
    height: 46,
    paddingHorizontal: 9,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeLgText: { fontSize: 15, fontWeight: '900' },
  heroDest: { color: colors.text, fontSize: 15, fontWeight: '800' },
  heroStop: { color: colors.muted, fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  heroEtaBox: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
    minWidth: 64,
    justifyContent: 'flex-end'
  },
  heroEtaNum: { color: colors.text, fontSize: 42, fontWeight: '900', letterSpacing: -1.2, lineHeight: 46 },
  heroEtaUnit: { color: colors.muted, fontSize: 13, fontWeight: '800' },
  heroEtaNone: { color: colors.muted, fontSize: 32, fontWeight: '800' },
  heroMeta: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 8, lineHeight: 16 },
  stopButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 52,
    marginTop: 11,
    paddingLeft: 8,
    paddingRight: 9,
    paddingVertical: 7,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.03)'
  },
  stopButtonIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: 'rgba(96,165,250,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  stopButtonLabel: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.7
  },
  stopButtonName: { color: colors.text, fontSize: 13.5, fontWeight: '700', marginTop: 1 },
  stopButtonAction: { color: '#93C5FD', fontSize: 11.5, fontWeight: '700' },

  dirRow: {
    flexDirection: 'row',
    gap: 4,
    marginHorizontal: 14,
    marginBottom: 8,
    padding: 4,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  dirBtn: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: 12
  },
  dirBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)'
  },
  dirText: { flex: 1, color: colors.muted, fontSize: 11.5, fontWeight: '700' },
  dirTextActive: { color: colors.text, fontWeight: '800' },
  dirEta: { color: colors.muted, fontSize: 11, fontWeight: '700', flexShrink: 0 },
  dirEtaActive: { color: colors.text, fontWeight: '800' },
  mapWrap: {
    height: 200,
    marginHorizontal: 14,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  map: { flex: 1 },
  mapPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    maxWidth: '78%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(13,16,22,0.92)',
    borderWidth: 1,
    borderColor: colors.border
  },
  mapDot: { width: 7, height: 7, borderRadius: 4 },
  mapPillText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },
  fitBtn: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(13,16,22,0.92)',
    borderWidth: 1,
    borderColor: colors.border
  },
  busMarker: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.white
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
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 7,
    minHeight: 46
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusLabel: { color: colors.text, fontSize: 11.5, fontWeight: '800' },
  statusTime: { flex: 1, color: colors.muted, fontSize: 11, fontWeight: '500', marginLeft: 2 },
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  refreshBtnPressed: { backgroundColor: 'rgba(255,255,255,0.12)' },
  inlineError: {
    color: '#FCA5A5',
    fontSize: 11.5,
    fontWeight: '600',
    paddingHorizontal: 16,
    paddingBottom: 4
  },
  busList: { paddingHorizontal: 14, paddingTop: 2, gap: 8 },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 2
  },
  busRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 64,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  busRowFocused: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderColor: 'rgba(255,255,255,0.24)'
  },
  busIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  busPlate: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  busSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  etaChip: {
    minWidth: 58,
    height: 34,
    paddingHorizontal: 9,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)'
  },
  etaText: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
  noBusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.02)'
  },
  noBusIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  noBusTitle: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  noBusSub: { color: colors.muted, fontSize: 11.5, marginTop: 2 },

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
