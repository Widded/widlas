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
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  ArrowRight,
  Bus,
  Check,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Search,
  X
} from 'lucide-react-native';

import { OfflineBanner, ErrorState, SkeletonList } from '../components/StateViews';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { etusLines, allStopsDB } from '../data/db';
import { getLineBuses, getNearestBus } from '../services/kentkart';
import { getLineColor, getLineInk } from '../lib/lineColors';
import {
  arrivalTimesForStop,
  haversineMeters,
  mergeOfficialEta
} from '../lib/liveEta';
import { useApp } from '../state/AppContext';

const BG = '#070D0B';
const CARD = '#101817';
const CARD_BORDER = 'rgba(255,255,255,0.07)';
const PILL_BG = 'rgba(255,255,255,0.075)';
const MINT = '#2DD4BF';
const MINT_BRIGHT = '#5EEAD4';
const TEXT = '#F4F8F6';
const SUBTLE = '#C7D2CE';
const MUTED = '#93A39D';
const LIVE_GREEN = '#34D399';

const normalize = (v) =>
  String(v || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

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

const lineSortValue = (code) => {
  const n = parseInt(code, 10);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
};

const shortTerminalName = (value) => {
  const name = String(value || '').trim();
  if (!name) return '';
  const words = name.split(/\s+/);
  const acronym = name.match(/\b[A-ZÇĞİÖŞÜ]{2,5}\b/);
  if (acronym && words.length > 2) return acronym[0];
  return name
    .replace(/^Sultan \d+\.\s*Murat\s+/i, '')
    .replace(/^Edirne\s+/i, '')
    .replace(/^Trakya Üni\.\s*/i, '')
    .trim();
};

const OPPOSITE_PLATFORM_MAX_METERS = 100;

// Durakta duran hatları, her hattın mantıksal duraktan geçen yönleriyle gruplar.
// Karşı yönün durağı farklı adla (ör. Gazimihal ↔ Cumhuriyet İlk Okulu) yakındaysa onu da eşler.
const directionGroupsForStop = (stopGroup) => {
  if (!stopGroup?.members?.length) return [];
  const groups = [];
  Object.values(etusLines).forEach((line) => {
    const lineDirs = line.directions || [];
    const directions = [];
    lineDirs.forEach((dir, idx) => {
      const ids = dir.stopIds || [];
      let targetStops = stopGroup.members.filter((member) =>
        ids.some((sid) => String(sid) === String(member.id))
      );
      if (!targetStops.length) {
        const oppositeServes = lineDirs.some(
          (otherDir, otherIdx) =>
            otherIdx !== idx &&
            (otherDir.stopIds || []).some((sid) =>
              stopGroup.members.some((member) => String(member.id) === String(sid))
            )
        );
        if (!oppositeServes) return;
        let nearest = null;
        ids.forEach((sid) => {
          const candidate = allStopsDB[String(sid)];
          if (!candidate || !Number.isFinite(candidate.lat) || !Number.isFinite(candidate.lon)) {
            return;
          }
          stopGroup.members.forEach((member) => {
            const distance = haversineMeters(member.lat, member.lon, candidate.lat, candidate.lon);
            if (
              distance <= OPPOSITE_PLATFORM_MAX_METERS &&
              (!nearest || distance < nearest.distance)
            ) {
              nearest = { stop: candidate, distance };
            }
          });
        });
        if (!nearest) return;
        targetStops = [nearest.stop];
      }
      const headSign = dir.headSign || '';
      directions.push({
        key: `${line.code}_${idx}`,
        groupId: stopGroup.id,
        code: line.code,
        direction: String(idx),
        dirIdx: idx,
        dest: destOf(headSign) || `Hat ${line.code}`,
        headSignText: formatHeadSign(headSign),
        color: getLineColor(line.code, line.color),
        targetStops,
        targetStop: targetStops[0]
      });
    });
    if (!directions.length) return;

    const endpoints = [];
    (line.directions || []).forEach((dir) => {
      const endpoint = destOf(dir.headSign);
      if (endpoint && !endpoints.some((e) => normalize(e) === normalize(endpoint))) {
        endpoints.push(endpoint);
      }
    });
    const stopNorm = normalize(stopGroup.name);
    const stopIdx = endpoints.findIndex((ep) => {
      const epNorm = normalize(ep);
      return (
        epNorm === stopNorm ||
        stopNorm.includes(epNorm) ||
        epNorm.includes(stopNorm) ||
        shortTerminalName(ep) === shortTerminalName(stopGroup.name)
      );
    });
    if (stopIdx > 0) {
      const [stopEndpoint] = endpoints.splice(stopIdx, 1);
      endpoints.push(stopEndpoint);
    }
    const title =
      endpoints.length > 1
        ? endpoints.slice(0, 2).map(shortTerminalName).join(' — ')
        : shortTerminalName(endpoints[0] || stopGroup.name);

    groups.push({
      key: line.code,
      code: line.code,
      color: getLineColor(line.code, line.color),
      title,
      directions,
      activeCount: directions.length
    });
  });
  return groups.sort(
    (a, b) => lineSortValue(a.code) - lineSortValue(b.code) || a.code.localeCompare(b.code, 'tr')
  );
};

const directionLabelOf = (dir) => {
  const parts = String(dir?.headSignText || '')
    .split(' → ')
    .map((part) => shortTerminalName(part))
    .filter(Boolean);
  return parts.join(' → ') || `${dir?.dest || ''} yönü`;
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

const ALL_STOPS = Object.values(allStopsDB).filter(
  (s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon)
);

// Aynı adlı durak kayıtları (ör. "1. Kent 1" / "1. Kent 2") tek mantıksal durağın yön platformlarıdır.
const STOP_GROUPS = (() => {
  const byName = new Map();
  ALL_STOPS.forEach((member) => {
    const key = normalize(member.name);
    if (!byName.has(key)) {
      byName.set(key, { id: key, name: member.name, members: [], routes: [] });
    }
    const group = byName.get(key);
    group.members.push(member);
    (member.routes || []).forEach((code) => {
      if (!group.routes.includes(code)) group.routes.push(code);
    });
  });
  return [...byName.values()];
})();
const STOP_GROUP_BY_KEY = new Map(STOP_GROUPS.map((group) => [group.id, group]));
const STOP_GROUP_BY_STOP_ID = new Map();
STOP_GROUPS.forEach((group) =>
  group.members.forEach((member) => STOP_GROUP_BY_STOP_ID.set(String(member.id), group))
);

const distanceToGroup = (group, pos) => {
  if (!group || !pos) return null;
  let best = Infinity;
  group.members.forEach((member) => {
    const distance = haversineMeters(pos.lat, pos.lon, member.lat, member.lon);
    if (distance < best) best = distance;
  });
  return Number.isFinite(best) ? best : null;
};

const findNearestStop = (pos) => {
  if (!pos) return null;
  let best = null;
  STOP_GROUPS.forEach((group) => {
    const distance = distanceToGroup(group, pos);
    if (distance == null) return;
    if (!best || distance < best.distance) best = { stop: group, distance };
  });
  return best;
};

const resolveTargetStop = (targetDir, pos) => {
  if (!targetDir) return null;
  const list = targetDir.targetStops?.length
    ? targetDir.targetStops
    : targetDir.targetStop
      ? [targetDir.targetStop]
      : [];
  if (!list.length) return null;
  if (list.length === 1 || !pos) return list[0];
  let best = list[0];
  let bestDistance = Infinity;
  list.forEach((member) => {
    const distance = haversineMeters(pos.lat, pos.lon, member.lat, member.lon);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = member;
    }
  });
  return best;
};

const stopsTextOf = (stopDiff) => {
  if (stopDiff == null) return '';
  if (stopDiff <= 0) return 'Durakta';
  return `${stopDiff} durak ötede`;
};

export default function NeredeScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { liveLocation, requestLocation } = useApp();
  const offline = useNetworkStatus();

  const initialStopId = (() => {
    const raw = Array.isArray(params.stopId) ? params.stopId[0] : params.stopId;
    return raw != null ? STOP_GROUP_BY_STOP_ID.get(String(raw))?.id || null : null;
  })();
  const [selectedStopId, setSelectedStopId] = useState(initialStopId);
  const [chosenDir, setChosenDir] = useState(null); // { stopId, key }
  const [dirQuery, setDirQuery] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [stopQuery, setStopQuery] = useState('');
  const silentInFlightRef = useRef(false);
  const activeLoadKeyRef = useRef(null);
  const positionRef = useRef(liveLocation);

  useEffect(() => {
    positionRef.current = liveLocation;
  }, [liveLocation]);

  const autoStop = useMemo(
    () => (liveLocation ? findNearestStop(liveLocation) : null),
    [liveLocation]
  );
  const stop = selectedStopId ? STOP_GROUP_BY_KEY.get(selectedStopId) || null : autoStop?.stop || null;
  const stopIdStr = stop?.id != null ? String(stop.id) : null;
  const stopDistance = stop && liveLocation ? distanceToGroup(stop, liveLocation) : null;

  const directionGroups = useMemo(() => directionGroupsForStop(stop), [stop]);
  const directionOptions = useMemo(
    () => directionGroups.flatMap((group) => group.directions),
    [directionGroups]
  );
  const selectedDir = useMemo(() => {
    if (!stopIdStr) return null;
    const match =
      chosenDir && chosenDir.stopId === stopIdStr
        ? directionOptions.find((opt) => opt.key === chosenDir.key)
        : null;
    if (match) return match;
    return directionOptions.length === 1 ? directionOptions[0] : null;
  }, [chosenDir, directionOptions, stopIdStr]);
  const filteredGroups = useMemo(() => {
    const q = normalize(dirQuery.trim());
    if (!q) return directionGroups;
    const matched = [];
    directionGroups.forEach((group) => {
      if (normalize(`${group.code} ${group.title}`).includes(q)) {
        matched.push(group);
        return;
      }
      const dirs = group.directions.filter((opt) =>
        normalize(`${opt.dest} yönü ${opt.headSignText}`).includes(q)
      );
      if (dirs.length) matched.push({ ...group, directions: dirs });
    });
    return matched;
  }, [directionGroups, dirQuery]);

  const loadDirection = useCallback(async (targetDir, silent = false, soft = false) => {
    if (!targetDir) return;
    const targetStop = resolveTargetStop(targetDir, positionRef.current);
    if (!targetStop) return;
    const key = `${targetDir.groupId}_${targetDir.key}`;
    const dirIdx = Number(targetDir.direction);
    if (silent) {
      if (silentInFlightRef.current) return;
      silentInFlightRef.current = true;
    } else {
      setLoading(true);
      setError('');
      if (!soft) {
        setRows([]);
        setUpdatedAt(null);
      }
    }
    try {
      const line = etusLines[targetDir.code];
      const dirData = line?.directions?.[dirIdx];
      if (!line || !dirData) throw new Error('no-direction');

      const [lineResult, nearResult] = await Promise.all([
        getLineBuses({ code: targetDir.code, direction: dirIdx })
          .then((value) => ({ value }))
          .catch((error) => ({ error })),
        getNearestBus({ stopId: targetStop.id, lat: targetStop.lat, lng: targetStop.lon })
          .then((value) => ({ value }))
          .catch((error) => ({ error }))
      ]);
      if (activeLoadKeyRef.current !== key) return;
      if (lineResult.error && nearResult.error) throw lineResult.error;

      const lineBuses = Array.isArray(lineResult.value) ? lineResult.value : [];
      const nearestBuses = Array.isArray(nearResult.value?.busList)
        ? nearResult.value.busList
        : [];
      const merged = mergeOfficialEta(lineBuses, nearestBuses, targetDir.code, dirIdx);
      const arrivals = arrivalTimesForStop({
        buses: merged,
        path: dirData.path,
        targetStop,
        stopCount: dirData.stopIds?.length || 20
      });

      // Güzergâh listesinde görünmeyen ama resmi nearest/bus'ta olan araçları da ekle.
      const linePlates = new Set(
        lineBuses.map((bus) => String(bus.plateNumber || bus.plate || '').trim()).filter(Boolean)
      );
      const officialOnly = [];
      nearestBuses.forEach((bus, idx) => {
        if (String(bus.displayRouteCode) !== String(targetDir.code)) return;
        if (String(bus.direction) !== String(dirIdx)) return;
        const etaRaw = Number(bus.timeDiff);
        if (!Number.isFinite(etaRaw) || etaRaw < 0) return;
        const plate = String(bus.plate || bus.plateNumber || '').trim();
        if (plate && linePlates.has(plate)) return;
        const stopDiffRaw = Number(bus.stopDiff);
        officialOnly.push({
          ...bus,
          busId: bus.busId || `official_${idx}`,
          plateNumber: plate,
          eta: Math.max(0, Math.round(etaRaw)),
          stopsLeft:
            Number.isFinite(stopDiffRaw) && stopDiffRaw >= 0 ? Math.round(stopDiffRaw) : null
        });
      });

      const parsed = [...arrivals, ...officialOnly]
        .map((bus, idx) => {
          const etaRaw = Number(bus.eta);
          if (!Number.isFinite(etaRaw)) return null;
          const stopsRaw = Number(bus.stopsLeft ?? bus.stopDiff);
          return {
            key: `${targetDir.code}_${targetDir.direction}_${
              bus.busId || bus.plateNumber || bus.plate || idx
            }`,
            plate: String(bus.plateNumber || bus.plate || '').trim(),
            eta: Math.max(0, Math.round(etaRaw)),
            stopDiff: Number.isFinite(stopsRaw) && stopsRaw >= 0 ? Math.round(stopsRaw) : null
          };
        })
        .filter(Boolean);
      parsed.sort((a, b) => a.eta - b.eta || (a.stopDiff ?? 99) - (b.stopDiff ?? 99));

      setRows(parsed);
      setUpdatedAt(Date.now());
      setError('');
    } catch (e) {
      if (!silent && activeLoadKeyRef.current === key) {
        setError(
          e?.message === 'api-origin-missing'
            ? 'Canlı veri adresi tanımlı değil (EXPO_PUBLIC_API_ORIGIN).'
            : 'Canlı veri alınamadı. İnternetini kontrol edip tekrar dene.'
        );
      }
    } finally {
      if (silent) silentInFlightRef.current = false;
      else setLoading(false);
    }
  }, []);

  // Seçili durak + yön için 5 saniyede bir yaklaşan araçları yenile.
  useEffect(() => {
    const key = isFocused && selectedDir ? `${selectedDir.groupId}_${selectedDir.key}` : null;
    activeLoadKeyRef.current = key;
    if (!key) return undefined;
    // oxlint-disable-next-line react/set-state-in-effect
    loadDirection(selectedDir);
    const timer = setInterval(() => loadDirection(selectedDir, true), 5000);
    return () => clearInterval(timer);
  }, [selectedDir, isFocused, loadDirection]);

  const pickerStops = useMemo(() => {
    const q = normalize(stopQuery.trim());
    return STOP_GROUPS.map((group) => {
      const names = [group.name, ...group.members.map((m) => m.fullName || m.name)].map(normalize);
      const score = !q
        ? 0
        : names.some((name) => name.startsWith(q))
          ? 0
          : names.some((name) => name.includes(q))
            ? 1
            : 2;
      return {
        s: group,
        dist: liveLocation ? distanceToGroup(group, liveLocation) : null,
        score
      };
    })
      .filter(({ score }) => !q || score < 2)
      .sort((a, b) => {
        if (q && a.score !== b.score) return a.score - b.score;
        if (!q) {
          if (a.dist != null && b.dist != null) return a.dist - b.dist;
          if ((a.dist != null) !== (b.dist != null)) return a.dist != null ? -1 : 1;
        }
        return a.s.name.localeCompare(b.s.name, 'tr');
      });
  }, [stopQuery, liveLocation]);

  const openPicker = () => {
    setStopQuery('');
    setPickerOpen(true);
  };

  const resetBoardState = () => {
    setRows([]);
    setUpdatedAt(null);
    setLoading(false);
    setError('');
  };

  const pickStop = (id) => {
    setSelectedStopId(id == null ? null : String(id));
    setChosenDir(null);
    setDirQuery('');
    resetBoardState();
    setPickerOpen(false);
    setStopQuery('');
  };

  const pickDirection = (opt) => {
    if (!stop) return;
    setChosenDir({ stopId: String(stop.id), key: opt.key });
    setDirQuery('');
    resetBoardState();
  };

  const openDirectionChooser = () => {
    if (!stop || directionOptions.length <= 1) return;
    setChosenDir(null);
    setDirQuery('');
    resetBoardState();
  };

  const openLiveMap = (dir) => {
    const targetStop = dir ? resolveTargetStop(dir, liveLocation) : null;
    router.push({
      pathname: '/live-map',
      params: {
        ...(dir?.code ? { code: dir.code } : {}),
        ...(dir?.direction != null ? { direction: String(dir.direction) } : {}),
        ...(targetStop?.id ? { stopId: String(targetStop.id) } : {})
      }
    });
  };

  const hero = rows[0] || null;
  const others = rows.slice(1);
  const initialLoading = loading && updatedAt == null && !error;
  const heroColor = selectedDir ? selectedDir.color : MINT;
  const selectedDirLabel = selectedDir ? directionLabelOf(selectedDir) : '';
  // Otobüs konumu: güzergâhtaki toplam durağa göre kalan durak oranı (20 durakta 15 kaldıysa %25).
  const routeStopCount = selectedDir
    ? etusLines[selectedDir.code]?.directions?.[selectedDir.dirIdx]?.stopIds?.length || 0
    : 0;
  const heroProgress = hero
    ? hero.stopDiff != null && routeStopCount > 0
      ? Math.max(0.06, Math.min(0.94, 1 - hero.stopDiff / routeStopCount))
      : 0.5
    : 0.5;

  return (
    <View style={styles.root}>
      {stop ? (
        <>
          <View style={[styles.topbar, { paddingTop: insets.top + 16 }]}>
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              style={({ pressed }) => [styles.headerBack, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Geri"
            >
              <ChevronLeft size={22} color={TEXT} />
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.canliBtn, pressed && styles.pressed]}
              onPress={() => openLiveMap(null)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Canlı araç haritasını aç"
            >
              <MapIcon size={15} color={MINT_BRIGHT} />
              <Text style={styles.canliBtnText}>Canlı</Text>
            </Pressable>
          </View>
          <View style={styles.stopHeading}>
            <Text style={styles.stopTitle} numberOfLines={2}>
              {stop.name}
            </Text>
            <View style={styles.stopMeta}>
              {stopDistance != null ? (
                <>
                  <Text style={styles.stopMetaText}>{fmtDist(stopDistance)} uzakta</Text>
                  <Text style={styles.metaDot}>·</Text>
                </>
              ) : null}
              <Pressable
                onPress={openPicker}
                hitSlop={8}
                style={({ pressed }) => [styles.changeLink, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Durak değiştir"
              >
                <Text style={styles.changeLinkText}>Durak değiştir</Text>
              </Pressable>
            </View>
          </View>
        </>
      ) : (
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={({ pressed }) => [styles.headerBack, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Geri"
          >
            <ChevronLeft size={22} color={TEXT} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.headerEyebrow}>OTOBÜS VARIŞ PANOSU</Text>
            <Text style={styles.headerTitle}>Nerede?</Text>
          </View>
          <Pressable
            style={({ pressed }) => [styles.canliBtn, pressed && styles.pressed]}
            onPress={() => openLiveMap(null)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Canlı araç haritasını aç"
          >
            <MapIcon size={15} color={MINT_BRIGHT} />
            <Text style={styles.canliBtnText}>Canlı</Text>
          </Pressable>
        </View>
      )}

      {offline ? (
        <View style={styles.offlineWrap}>
          <OfflineBanner text="Çevrimdışısın — yaklaşan araçlar güncellenmiyor." />
        </View>
      ) : null}

      {!stop ? (
        <View style={styles.locationWrap}>
          <View style={styles.locationCard}>
            <View style={styles.locationIcon}>
              <MapPin size={24} color={MINT_BRIGHT} />
            </View>
            <Text style={styles.locationTitle}>Bulunduğun durağı seç</Text>
            <Text style={styles.locationSub}>
              Yaklaşan otobüsleri ve varış dakikalarını görmek için konumunu kullan ya da
              listeden bir durak seç.
            </Text>
            <Pressable
              onPress={() => requestLocation()}
              style={({ pressed }) => [styles.locationPrimary, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Konumumu kullan"
            >
              <Crosshair size={15} color={BG} />
              <Text style={styles.locationPrimaryText}>Konumumu Kullan</Text>
            </Pressable>
            <Pressable
              onPress={openPicker}
              style={({ pressed }) => [styles.locationSecondary, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Durak seç"
            >
              <MapPin size={15} color={TEXT} />
              <Text style={styles.locationSecondaryText}>Durak Seç</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          {!selectedDir ? (
            <ScrollView
              style={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.board,
                { paddingTop: 0, paddingBottom: insets.bottom + 28 }
              ]}
            >
              <View style={styles.dirSearch}>
                <Search size={17} color={MUTED} />
                <TextInput
                  style={styles.dirSearchInput}
                  value={dirQuery}
                  onChangeText={setDirQuery}
                  placeholder="Hat veya yön ara..."
                  placeholderTextColor={MUTED}
                  autoCorrect={false}
                  autoCapitalize="none"
                  returnKeyType="search"
                  accessibilityLabel="Hat veya yön ara"
                />
                {dirQuery.length > 0 ? (
                  <Pressable
                    onPress={() => setDirQuery('')}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Aramayı temizle"
                  >
                    <X size={15} color={MUTED} />
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.dirSectionHead}>
                <Text style={styles.dirSectionTitle}>HANGİ YÖNE GİDECEKSİN?</Text>
                <Text style={styles.dirCount}>{filteredGroups.length} hat</Text>
              </View>

              {filteredGroups.length > 0 ? (
                <View style={{ gap: 12 }}>
                  {filteredGroups.map((group) => (
                    <View key={group.key} style={styles.lineGroup}>
                      <View style={styles.lineGroupHead}>
                        <View style={[styles.lineBadge, { backgroundColor: group.color }]}>
                          <Text style={[styles.lineBadgeText, { color: getLineInk(group.color) }]}>
                            {group.code}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.lineGroupTitle} numberOfLines={2}>
                            {group.title}
                          </Text>
                          <Text style={styles.lineGroupSub}>{group.activeCount} yön aktif</Text>
                        </View>
                      </View>
                      <View>
                        {group.directions.map((opt, dirIndex) => (
                          <Pressable
                            key={opt.key}
                            style={({ pressed }) => [
                              styles.groupDir,
                              dirIndex > 0 && styles.groupDirBorder,
                              pressed && styles.groupDirPressed
                            ]}
                            onPress={() => pickDirection(opt)}
                            accessibilityRole="button"
                            accessibilityLabel={`${group.code} ${opt.dest} yönü`}
                          >
                            {Number(opt.direction) === 0 ? (
                              <ArrowRight size={17} color={MINT_BRIGHT} />
                            ) : (
                              <ArrowLeft size={17} color={MINT_BRIGHT} />
                            )}
                            <Text style={styles.groupDirLabel}>{opt.dest} yönü</Text>
                            <ChevronRight size={16} color={MUTED} />
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.emptyCard}>
                  <View style={styles.emptyIcon}>
                    <Search size={20} color={MUTED} />
                  </View>
                  <Text style={styles.emptyTitle}>Yön bulunamadı</Text>
                  <Text style={styles.emptySub}>
                    “{dirQuery}” aramasına uyan bir hat veya yön yok.
                  </Text>
                </View>
              )}
            </ScrollView>
          ) : (
            <>
              <Pressable
                style={({ pressed }) => [styles.selectedDir, pressed && styles.rowPressed]}
                onPress={openDirectionChooser}
                accessibilityRole="button"
                accessibilityLabel={`Seçili yön: ${selectedDir.code} ${selectedDirLabel}${
                  directionOptions.length > 1 ? '. Yön değiştir' : ''
                }`}
              >
                <View style={[styles.selectedDirBadge, { backgroundColor: selectedDir.color }]}>
                  <Text
                    style={[styles.selectedDirBadgeText, { color: getLineInk(selectedDir.color) }]}
                  >
                    {selectedDir.code}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.selectedDirEyebrow}>SEÇİLİ YÖN</Text>
                  <Text style={styles.selectedDirTitle} numberOfLines={1}>
                    {selectedDirLabel}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.selectedDirChange,
                    directionOptions.length <= 1 && styles.selectedDirChangeStatic
                  ]}
                >
                  {directionOptions.length > 1 ? 'Değiştir' : 'Tek yön'}
                </Text>
              </Pressable>

              <View style={styles.statusRow}>
                <View style={[styles.statusDot, offline && { backgroundColor: '#FBBF24' }]} />
                <Text style={styles.statusLabel}>{offline ? 'Çevrimdışı' : 'Canlı'}</Text>
                <Text style={styles.statusTime} numberOfLines={1} accessibilityLiveRegion="polite">
                  {updatedAt
                    ? fmtTime(updatedAt)
                    : error
                      ? 'Bağlanamadı'
                      : loading
                        ? 'Güncelleniyor…'
                        : 'Bağlanıyor…'}
                </Text>
                <Pressable
                  onPress={() => loadDirection(selectedDir, false, true)}
                  style={({ pressed }) => [styles.refreshAction, pressed && styles.pressed]}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Yaklaşan araçları yenile"
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={MINT_BRIGHT} />
                  ) : (
                    <RefreshCw size={14} color={MINT_BRIGHT} />
                  )}
                  <Text style={styles.refreshActionText}>Yenile</Text>
                </Pressable>
              </View>

          {error && updatedAt != null ? (
            <Text style={styles.inlineError}>{error}</Text>
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.board, { paddingBottom: insets.bottom + 28 }]}
            refreshControl={
              <RefreshControl
                refreshing={loading && updatedAt != null}
                onRefresh={() => loadDirection(selectedDir, false, true)}
                tintColor={MUTED}
                colors={[MUTED]}
              />
            }
          >
            {initialLoading ? (
              <SkeletonList count={3} />
            ) : error && updatedAt == null ? (
              <ErrorState
                message={error}
                onRetry={() => loadDirection(selectedDir)}
              />
            ) : hero ? (
              <>
                <View style={styles.heroCard}>
                  <View style={styles.heroTop}>
                    <View style={[styles.heroBadge, { backgroundColor: heroColor }]}>
                      <Text style={[styles.heroBadgeText, { color: getLineInk(heroColor) }]}>
                        {selectedDir.code}
                      </Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.heroEyebrow}>YAKLAŞAN İLK ARAÇ</Text>
                      {hero.plate ? (
                        <Text style={styles.heroPlate} numberOfLines={1}>
                          {hero.plate}
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.heroEtaBox}>
                      <Text style={styles.heroEtaNum}>
                        {hero.eta <= 0 ? '<1' : hero.eta}
                      </Text>
                      <Text style={styles.heroEtaUnit}>dk</Text>
                    </View>
                  </View>

                  <View style={styles.timeline}>
                    <View style={styles.track}>
                      <View style={styles.trackBase} />
                      <View
                        style={[
                          styles.trackFill,
                          {
                            left: `${heroProgress * 100}%`,
                            backgroundColor: selectedDir.color
                          }
                        ]}
                      />
                      <View style={styles.trackStart} />
                      <View style={styles.trackEnd} />
                      <View
                        style={[
                          styles.trackBus,
                          {
                            left: `${heroProgress * 100}%`,
                            backgroundColor: selectedDir.color
                          }
                        ]}
                      >
                        <Bus size={14} color={getLineInk(selectedDir.color)} />
                      </View>
                    </View>
                    <View style={styles.trackLabels}>
                      <Text style={styles.trackLabel}>
                        {stopsTextOf(hero.stopDiff) || 'Yaklaşıyor'}
                      </Text>
                      <Text style={styles.trackTarget}>Bu durak</Text>
                    </View>
                  </View>

                  <View style={styles.heroDivider} />

                  <Pressable
                    style={({ pressed }) => [styles.mapBtn, pressed && styles.mapBtnPressed]}
                    onPress={() => openLiveMap(selectedDir)}
                    accessibilityRole="button"
                    accessibilityLabel={`${selectedDir.code} ${selectedDir.dest} yönü. Canlı haritada gör`}
                  >
                    <LocateFixed size={16} color={MINT_BRIGHT} />
                    <Text style={styles.mapBtnText}>Canlı haritada gör</Text>
                    <ChevronRight size={17} color={MINT_BRIGHT} />
                  </Pressable>
                </View>

                {others.length > 0 ? (
                  <View style={styles.othersSection}>
                    <View style={styles.sectionHead}>
                      <Text style={styles.sectionTitle}>SIRADAKİ ARAÇLAR</Text>
                      <Text style={styles.countText}>{others.length} araç</Text>
                    </View>
                    <View style={styles.nextCard}>
                      {others.map((row, idx) => (
                        <Pressable
                          key={row.key}
                          style={({ pressed }) => [
                            styles.nextRow,
                            idx > 0 && styles.nextRowBorder,
                            pressed && styles.nextRowPressed
                          ]}
                          onPress={() => openLiveMap(selectedDir)}
                          accessibilityRole="button"
                          accessibilityLabel={`${selectedDir.code} ${selectedDir.dest} yönü, ${
                            row.eta <= 0 ? '1 dakikadan az' : `${row.eta} dakika`
                          }. Canlı haritada gör`}
                        >
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.nextStops}>
                              {stopsTextOf(row.stopDiff) || 'Yaklaşıyor'}
                            </Text>
                            {row.plate ? (
                              <Text style={styles.nextPlate}>{row.plate}</Text>
                            ) : null}
                          </View>
                          <Text style={styles.nextEta}>
                            {row.eta <= 0 ? '<1' : row.eta} dk
                          </Text>
                          <ChevronRight size={16} color={MUTED} />
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
              </>
            ) : updatedAt != null ? (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIcon}>
                  <Bus size={22} color={MUTED} />
                </View>
                <Text style={styles.emptyTitle}>Yaklaşan araç yok</Text>
                <Text style={styles.emptySub}>
                  {selectedDir.code} hattının {selectedDir.dest} yönünde bu durağa yaklaşan
                  canlı otobüs görünmüyor. Pano 5 saniyede bir otomatik güncellenir.
                </Text>
                {directionOptions.length > 1 ? (
                  <Pressable
                    onPress={openDirectionChooser}
                    style={({ pressed }) => [styles.emptyAction, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="Başka yön seç"
                  >
                    <Text style={styles.emptyActionText}>Başka yön seç</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <SkeletonList count={3} />
            )}
          </ScrollView>
            </>
          )}
        </>
      )}

      <Modal
        visible={pickerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={styles.modalBackdropPress}
            onPress={() => setPickerOpen(false)}
            accessibilityLabel="Kapat"
          />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle}>Durak değiştir</Text>
                <Text style={styles.modalSub}>
                  {stopQuery
                    ? `${pickerStops.length} sonuç`
                    : liveLocation
                      ? 'Yakınındaki duraklar üstte'
                      : 'Tüm duraklar'}
                </Text>
              </View>
              <Pressable
                style={({ pressed }) => [styles.modalClose, pressed && styles.pressed]}
                onPress={() => setPickerOpen(false)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Kapat"
              >
                <X size={18} color={TEXT} />
              </Pressable>
            </View>

            <View style={styles.modalSearch}>
              <Search size={16} color={MUTED} />
              <TextInput
                style={styles.modalSearchInput}
                value={stopQuery}
                onChangeText={setStopQuery}
                placeholder="Durak adı ara…"
                placeholderTextColor={MUTED}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
                accessibilityLabel="Durak ara"
              />
              {stopQuery.length > 0 ? (
                <Pressable
                  onPress={() => setStopQuery('')}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Aramayı temizle"
                >
                  <X size={15} color={MUTED} />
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
                  !selectedStopId && styles.pickerRowActive,
                  pressed && styles.rowPressed
                ]}
                onPress={() => pickStop(null)}
                accessibilityRole="button"
                accessibilityState={{ selected: !selectedStopId }}
                accessibilityLabel="Konumuma en yakın durak"
              >
                <View style={[styles.pickerIcon, styles.pickerIconNearest]}>
                  <LocateFixed size={15} color={MINT_BRIGHT} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.pickerName}>Konumuma en yakın durak</Text>
                  {autoStop?.distance != null ? (
                    <Text style={styles.pickerSub}>{fmtDist(autoStop.distance)} uzakta</Text>
                  ) : null}
                </View>
                {!selectedStopId ? <Check size={17} color={MINT_BRIGHT} /> : null}
              </Pressable>

              {pickerStops.map(({ s, dist }) => {
                const selected = String(selectedStopId) === String(s.id);
                const routeCodesOfStop = [...new Set(s.routes || [])].slice(0, 6);
                return (
                  <Pressable
                    key={s.id}
                    style={({ pressed }) => [
                      styles.pickerRow,
                      selected && styles.pickerRowActive,
                      pressed && styles.rowPressed
                    ]}
                    onPress={() => pickStop(String(s.id))}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${s.name}${dist != null ? `, ${Math.round(dist)} metre` : ''}`}
                  >
                    <View style={styles.pickerIcon}>
                      <MapPin size={15} color={selected ? MINT_BRIGHT : MUTED} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.pickerName} numberOfLines={1}>
                        {s.name}
                      </Text>
                      {routeCodesOfStop.length > 0 ? (
                        <Text style={styles.pickerSub} numberOfLines={1}>
                          {routeCodesOfStop.join(' · ')}
                        </Text>
                      ) : null}
                    </View>
                    {dist != null ? <Text style={styles.pickerDist}>{fmtDist(dist)}</Text> : null}
                    {selected ? <Check size={17} color={MINT_BRIGHT} /> : null}
                  </Pressable>
                );
              })}

              {pickerStops.length === 0 ? (
                <View style={styles.pickerEmpty}>
                  <Search size={20} color={MUTED} />
                  <Text style={styles.pickerEmptyText}>
                    “{stopQuery}” için durak bulunamadı.
                  </Text>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  pressed: { opacity: 0.82 },
  offlineWrap: { paddingHorizontal: 16, paddingBottom: 8 },

  // Üst başlık
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12
  },
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16
  },
  stopHeading: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 14
  },
  stopTitle: {
    color: TEXT,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.8,
    lineHeight: 32
  },
  stopMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 7
  },
  stopMetaText: { color: MUTED, fontSize: 13, fontWeight: '500' },
  metaDot: { color: 'rgba(255,255,255,0.28)', fontSize: 13 },
  changeLink: { paddingVertical: 8, paddingHorizontal: 2, marginVertical: -8 },
  changeLinkText: { color: MINT_BRIGHT, fontSize: 13, fontWeight: '800' },
  headerBack: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  headerEyebrow: {
    color: MUTED,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.9
  },
  headerTitle: { color: TEXT, fontSize: 27, fontWeight: '800', letterSpacing: -0.5, lineHeight: 31 },
  canliBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.075)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0
  },
  canliBtnText: { color: TEXT, fontSize: 12.5, fontWeight: '700' },

  // Durak yokken
  locationWrap: { paddingHorizontal: 16, paddingTop: 8 },
  locationCard: {
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 26,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  locationIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: 'rgba(45,212,191,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  locationTitle: { color: TEXT, fontSize: 19, fontWeight: '800' },
  locationSub: {
    color: MUTED,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 290
  },
  locationPrimary: {
    marginTop: 18,
    width: '100%',
    maxWidth: 300,
    height: 48,
    borderRadius: 999,
    backgroundColor: MINT_BRIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  locationPrimaryText: { color: BG, fontSize: 13, fontWeight: '800' },
  locationSecondary: {
    marginTop: 8,
    width: '100%',
    maxWidth: 300,
    height: 48,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: 'rgba(255,255,255,0.045)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  locationSecondaryText: { color: TEXT, fontSize: 13, fontWeight: '700' },

  // Durak kartı
  stopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
    minHeight: 84,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  stopCardPressed: { backgroundColor: '#15211E' },
  stopPin: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  stopEyebrow: { color: MUTED, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8 },
  stopName: { color: TEXT, fontSize: 17.5, fontWeight: '800', lineHeight: 21, marginTop: 2 },
  stopSub: { color: MUTED, fontSize: 11.5, fontWeight: '500', marginTop: 3 },
  changePill: {
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: PILL_BG,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  changePillText: { color: TEXT, fontSize: 12, fontWeight: '700' },

  dirSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    height: 54,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    backgroundColor: '#0F1514',
    paddingHorizontal: 14,
    marginTop: 2,
    marginBottom: 16
  },
  dirSearchInput: { flex: 1, color: TEXT, fontSize: 14.5, paddingVertical: 0 },
  dirSectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
    marginBottom: 12
  },
  dirSectionTitle: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6
  },
  dirCount: { color: MUTED, fontSize: 12, fontWeight: '600' },
  lineGroup: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD,
    overflow: 'hidden'
  },
  lineGroupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.055)'
  },
  lineBadge: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  lineBadgeText: { fontSize: 16, fontWeight: '900' },
  lineGroupTitle: { color: TEXT, fontSize: 15.5, fontWeight: '800', lineHeight: 20 },
  lineGroupSub: { color: MUTED, fontSize: 12, fontWeight: '500', marginTop: 3 },
  groupDir: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 11
  },
  groupDirBorder: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.055)' },
  groupDirPressed: { backgroundColor: 'rgba(255,255,255,0.035)' },
  groupDirLabel: { flex: 1, color: TEXT, fontSize: 13.5, fontWeight: '600', lineHeight: 18 },
  dirCard: { marginTop: 0, minHeight: 64, paddingVertical: 10, paddingHorizontal: 12 },
  dirBadge: { minWidth: 42, height: 38, borderRadius: 12 },
  dirTitle: { color: TEXT, fontSize: 15.5, fontWeight: '800', lineHeight: 19, marginTop: 1 },

  // Seçili yön kartı
  selectedDir: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  selectedDirBadge: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  selectedDirBadgeText: { fontSize: 15, fontWeight: '900' },
  selectedDirEyebrow: { color: MUTED, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.7 },
  selectedDirTitle: { color: TEXT, fontSize: 14.5, fontWeight: '800', lineHeight: 18, marginTop: 2 },
  selectedDirChange: { color: MINT_BRIGHT, fontSize: 12.5, fontWeight: '700', flexShrink: 0 },
  selectedDirChangeStatic: { color: MUTED },

  // Canlı durum satırı
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingVertical: 8,
    minHeight: 38
  },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: LIVE_GREEN },
  statusLabel: { color: TEXT, fontSize: 12.5, fontWeight: '700' },
  statusTime: {
    flex: 1,
    color: SUBTLE,
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.2
  },
  refreshAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 4
  },
  refreshActionText: { color: MINT_BRIGHT, fontSize: 12, fontWeight: '700' },
  inlineError: {
    color: '#FCA5A5',
    fontSize: 11.5,
    fontWeight: '600',
    paddingHorizontal: 18,
    paddingBottom: 4
  },

  board: { paddingHorizontal: 16, paddingTop: 6 },

  // İlk araç kartı
  heroCard: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 4,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  heroBadge: {
    width: 48,
    height: 46,
    paddingHorizontal: 6,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  heroBadgeText: { fontSize: 16, fontWeight: '900' },
  heroEyebrow: {
    color: MINT_BRIGHT,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    lineHeight: 14
  },
  heroPlate: {
    color: SUBTLE,
    fontSize: 12.5,
    fontWeight: '600',
    letterSpacing: 0.2,
    marginTop: 5
  },
  heroEtaBox: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
    marginLeft: 4,
    flexShrink: 0
  },
  heroEtaNum: { color: TEXT, fontSize: 34, fontWeight: '900', letterSpacing: -1, lineHeight: 36 },
  heroEtaUnit: { color: SUBTLE, fontSize: 12, fontWeight: '700' },

  timeline: { marginTop: 16 },
  track: { height: 32, marginHorizontal: 2, position: 'relative' },
  trackBase: {
    position: 'absolute',
    left: 8,
    right: 8,
    top: 14.5,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.16)'
  },
  trackFill: {
    position: 'absolute',
    right: 8,
    top: 14.5,
    height: 3,
    borderRadius: 2,
    zIndex: 1
  },
  trackStart: {
    position: 'absolute',
    left: 0,
    top: 12,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#6B7280',
    zIndex: 3
  },
  trackEnd: {
    position: 'absolute',
    right: 0,
    top: 12,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: MINT_BRIGHT,
    zIndex: 3
  },
  trackBus: {
    position: 'absolute',
    top: -3,
    width: 38,
    height: 38,
    marginLeft: -19,
    borderRadius: 19,
    borderWidth: 5,
    borderColor: CARD,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2
  },
  trackLabels: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 2
  },
  trackLabel: { color: SUBTLE, fontSize: 12.5, fontWeight: '600' },
  trackTarget: { color: MINT_BRIGHT, fontSize: 12.5, fontWeight: '700' },

  heroDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.065)', marginTop: 12 },
  mapBtn: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
    paddingVertical: 2
  },
  mapBtnPressed: { opacity: 0.78 },
  mapBtnText: { flex: 1, color: MINT_BRIGHT, fontSize: 13.5, fontWeight: '700' },

  // Sıradaki araçlar
  othersSection: { marginTop: 18 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 10
  },
  sectionTitle: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8
  },
  countText: { color: MUTED, fontSize: 12, fontWeight: '600' },
  nextCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD,
    overflow: 'hidden'
  },
  nextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 12
  },
  nextRowBorder: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.055)' },
  nextRowPressed: { backgroundColor: 'rgba(255,255,255,0.035)' },
  nextStops: { color: TEXT, fontSize: 14, fontWeight: '700', lineHeight: 18 },
  nextPlate: { color: MUTED, fontSize: 12, fontWeight: '500', letterSpacing: 0.2, marginTop: 4 },
  nextEta: { color: TEXT, fontSize: 13.5, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 72,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  rowPressed: { backgroundColor: '#15211E' },
  badge: {
    minWidth: 44,
    height: 42,
    paddingHorizontal: 7,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeText: { fontSize: 15, fontWeight: '900' },
  rowDest: { color: TEXT, fontSize: 15, fontWeight: '700', lineHeight: 19 },
  rowSub: { color: MUTED, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  etaChip: {
    minWidth: 48,
    height: 30,
    paddingHorizontal: 9,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PILL_BG
  },
  etaChipText: { color: TEXT, fontSize: 12, fontWeight: '700' },

  // Boş durum
  emptyCard: {
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 28,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 11
  },
  emptyTitle: { color: TEXT, fontSize: 17, fontWeight: '800' },
  emptySub: {
    color: MUTED,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 280
  },
  emptyAction: {
    marginTop: 14,
    minHeight: 42,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: PILL_BG,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyActionText: { color: TEXT, fontSize: 12.5, fontWeight: '700' },
  routesBlock: { marginTop: 20, gap: 10, paddingHorizontal: 2 },
  routeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  routeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingLeft: 5,
    paddingRight: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  routeChipBadge: {
    minWidth: 36,
    height: 28,
    paddingHorizontal: 6,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center'
  },
  routeChipBadgeText: { fontSize: 11.5, fontWeight: '900' },
  routeChipText: { color: MINT_BRIGHT, fontSize: 12, fontWeight: '700' },

  // Durak seçici
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.68)', justifyContent: 'flex-end' },
  modalBackdropPress: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  modalSheet: {
    maxHeight: '82%',
    backgroundColor: '#0B1210',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: CARD_BORDER,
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
  modalTitle: { color: TEXT, fontSize: 21, fontWeight: '800' },
  modalSub: { color: MUTED, fontSize: 12, fontWeight: '500', marginTop: 2 },
  modalClose: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: CARD_BORDER
  },
  modalSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: 'rgba(255,255,255,0.045)',
    paddingHorizontal: 13,
    marginBottom: 8
  },
  modalSearchInput: { flex: 1, color: TEXT, fontSize: 14.5, paddingVertical: 0 },
  pickerList: { paddingBottom: 8 },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)'
  },
  pickerRowActive: { backgroundColor: 'rgba(45,212,191,0.08)' },
  pickerIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    flexShrink: 0
  },
  pickerIconNearest: { backgroundColor: 'rgba(45,212,191,0.12)' },
  pickerName: { color: TEXT, fontSize: 14, fontWeight: '600' },
  pickerSub: { color: MUTED, fontSize: 11, fontWeight: '500', marginTop: 2 },
  pickerDist: { color: MUTED, fontSize: 11.5, fontWeight: '600' },
  pickerEmpty: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  pickerEmptyText: { color: MUTED, fontSize: 13, textAlign: 'center' }
});
