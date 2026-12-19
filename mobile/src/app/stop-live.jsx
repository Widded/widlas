import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { RefreshCw, MapPin, Search, X, ChevronRight } from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { OfflineBanner, NoBusState } from '../components/StateViews';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { etusLines, allStopsDB } from '../data/db';
import { getNearestBus } from '../services/kentkart';
import { getLineColor } from '../lib/lineColors';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const normalize = (v) => String(v || '').toLocaleLowerCase('tr').trim();

const distanceMeters = (a, b) => {
  if (!a || !b) return null;
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

const fallbackRoutes = (stop) => {
  const rows = [];
  (stop.routes || []).forEach((code) => {
    const line = etusLines[code];
    if (!line) return;
    (line.directions || []).forEach((dir, idx) => {
      const ids = dir.stopIds || [];
      const hasStop =
        ids.includes(stop.id) ||
        ids.some((sid) => normalize(allStopsDB[sid]?.name) === normalize(stop.name));
      if (hasStop) {
        rows.push({
          displayRouteCode: code,
          direction: String(idx),
          headSign: dir.headSign || ''
        });
      }
    });
  });
  return rows;
};

const ALL_STOPS = Object.values(allStopsDB).filter(
  (s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon)
);

export default function StopLiveScreen() {
  const { stopId: stopIdParam } = useLocalSearchParams();
  const router = useRouter();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { liveLocation, requestLocation, showToast } = useApp();

  const [stop, setStop] = useState(() =>
    stopIdParam && allStopsDB[String(stopIdParam)] ? allStopsDB[String(stopIdParam)] : null
  );
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [stopQuery, setStopQuery] = useState('');
  const offline = useNetworkStatus();
  const silentInFlightRef = useRef(false);

  const loadStop = useCallback(async (targetStop, silent = false) => {
    if (!targetStop) return;
    if (silent) {
      if (silentInFlightRef.current) return;
      silentInFlightRef.current = true;
    }
    if (!silent) {
      setLoading(true);
      setError('');
      setRows(
        fallbackRoutes(targetStop).map((route) => ({
          key: `${route.displayRouteCode}_${route.direction}`,
          code: route.displayRouteCode,
          direction: route.direction,
          headSign: route.headSign,
          eta: null,
          role: null,
          color: getLineColor(route.displayRouteCode, etusLines[route.displayRouteCode]?.color)
        }))
      );
    }
    try {
      const json = await getNearestBus({
        stopId: targetStop.id,
        lat: targetStop.lat,
        lng: targetStop.lon
      });

      const buses = json.busList || [];
      const busMap = new Map();
      buses.forEach((bus) => {
        const key = `${bus.displayRouteCode}_${bus.direction}`;
        const eta =
          bus.timeDiff !== '' && Number.isFinite(Number(bus.timeDiff))
            ? Number(bus.timeDiff)
            : Number.POSITIVE_INFINITY;
        const prev = busMap.get(key);
        const prevEta =
          prev && prev.timeDiff !== '' && Number.isFinite(Number(prev.timeDiff))
            ? Number(prev.timeDiff)
            : Number.POSITIVE_INFINITY;
        if (!prev || eta < prevEta) busMap.set(key, bus);
      });

      const routeMap = new Map();
      const addRoute = (route) => {
        if (!route?.displayRouteCode) return;
        const code = route.displayRouteCode;
        const direction = String(route.direction ?? '0');
        const key = `${code}_${direction}`;
        const existing = routeMap.get(key);
        if (!existing) {
          routeMap.set(key, { displayRouteCode: code, direction, headSign: route.headSign || '' });
        } else if (!existing.headSign && route.headSign) {
          existing.headSign = route.headSign;
        }
      };

      fallbackRoutes(targetStop).forEach(addRoute);
      (json.routeList || []).forEach(addRoute);
      buses.forEach((bus) =>
        addRoute({
          displayRouteCode: bus.displayRouteCode,
          direction: bus.direction,
          headSign: bus.headSign || bus.displayName
        })
      );

      const nextRows = [...routeMap.values()].map((route) => {
        const code = route.displayRouteCode;
        const direction = String(route.direction);
        const bus = busMap.get(`${code}_${direction}`) || null;
        const eta =
          bus && bus.timeDiff !== '' && Number.isFinite(Number(bus.timeDiff))
            ? Number(bus.timeDiff)
            : null;

        const dir = etusLines[code]?.directions?.[Number(direction)];
        const ids = dir?.stopIds || [];
        let role = null;
        if (dir && ids.length) {
          const idx = ids.findIndex(
            (sid) =>
              sid === targetStop.id ||
              normalize(allStopsDB[sid]?.name) === normalize(targetStop.name)
          );
          if (idx === 0) role = 'origin';
          else if (idx === ids.length - 1) role = 'terminus';
        }

        return {
          key: `${code}_${direction}`,
          code,
          direction,
          headSign: route.headSign || dir?.headSign || '',
          eta,
          role,
          color: getLineColor(code, etusLines[code]?.color)
        };
      });

      nextRows.sort((a, b) => {
        if (a.eta != null && b.eta != null) return a.eta - b.eta;
        if (a.eta != null) return -1;
        if (b.eta != null) return 1;
        return a.code.localeCompare(b.code, 'tr');
      });

      setRows(nextRows);
      setUpdatedAt(Date.now());
    } catch (e) {
      setError(
        e?.message === 'api-origin-missing'
          ? 'Canlı veri adresi tanımlı değil (EXPO_PUBLIC_API_ORIGIN).'
          : 'Canlı veri alınamadı.'
      );
    } finally {
      if (silent) silentInFlightRef.current = false;
      else setLoading(false);
    }
  }, []);

  // Durak yoksa: konumdan en yakın durağı seç
  useEffect(() => {
    if (stop) return;
    let cancelled = false;
    (async () => {
      let loc = liveLocation;
      if (!loc) loc = await requestLocation();
      if (cancelled || !loc) return;
      let best = null;
      ALL_STOPS.forEach((s) => {
        const d = distanceMeters(loc, s);
        if (!best || d < best.distance) best = { stop: s, distance: d };
      });
      if (best) setStop(best.stop);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop, liveLocation]);

  // Durak değişince yükle + odaktayken 5 sn'de bir sessiz yenile
  useEffect(() => {
    if (!stop || !isFocused) return undefined;
    loadStop(stop);
    const timer = setInterval(() => loadStop(stop, true), 5000);
    return () => clearInterval(timer);
  }, [stop, loadStop, isFocused]);

  const distanceToStop = distanceMeters(liveLocation, stop);
  const noLiveBus =
    !loading && !error && rows.length > 0 && rows.every((row) => row.eta == null);

  const pickerStops = useMemo(() => {
    const q = normalize(stopQuery);
    if (!q) return ALL_STOPS.slice(0, 40);
    return ALL_STOPS.filter((s) => normalize(s.name).includes(q)).slice(0, 40);
  }, [stopQuery]);

  return (
    <View style={styles.root}>
      <ScreenHeader title="Durakta Ne Var?" subtitle="KENTKART · CANLI" />

      {offline && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 10 }}>
          <OfflineBanner text="Çevrimdışısın — seferler güncellenmiyor, son veriler gösteriliyor." />
        </View>
      )}

      {!stop ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.muted} />
          <Text style={styles.mutedText}>En yakın durak bulunuyor…</Text>
        </View>
      ) : (
        <>
          <View style={styles.stopCard}>
            <View style={styles.iconWrap}>
              <MapPin size={17} color={colors.muted} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.stopName} numberOfLines={1}>
                {stop.name}
              </Text>
              <Text style={styles.stopSub}>
                {distanceToStop != null
                  ? `Size ${Math.round(distanceToStop)} m uzaklıkta`
                  : 'Seçili durak'}
              </Text>
            </View>
            <Pressable style={styles.smallBtn} onPress={() => setPickerOpen(true)}>
              <Text style={styles.smallBtnText}>Durak değiştir</Text>
            </Pressable>
          </View>

          <View style={styles.toolbar}>
            <Text style={styles.toolbarText}>
              {updatedAt
                ? `Son güncelleme: ${new Date(updatedAt).toLocaleTimeString('tr-TR', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit'
                  })}`
                : 'Yükleniyor…'}
            </Text>
            <Pressable
              style={styles.refreshBtn}
              onPress={() => loadStop(stop)}
              hitSlop={8}
            >
              {loading ? (
                <ActivityIndicator size="small" color={colors.muted} />
              ) : (
                <RefreshCw size={15} color={colors.muted} />
              )}
              <Text style={styles.refreshText}>Yenile</Text>
            </Pressable>
          </View>

          {error ? (
            <View style={styles.errorRow}>
              <Text style={styles.errorText} numberOfLines={2}>
                {error}
              </Text>
              <Pressable style={styles.errorRetry} onPress={() => loadStop(stop)}>
                <RefreshCw size={12} color={colors.bg} />
                <Text style={styles.errorRetryText}>Tekrar dene</Text>
              </Pressable>
            </View>
          ) : null}

          <ScrollView contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}>
            {noLiveBus ? (
              <>
                <NoBusState
                  title="Şu an otobüs yok"
                  description="Bu duraktan geçen canlı araç görünmüyor. Biraz sonra tekrar dene ya da başka bir durak seç."
                  primaryLabel="Tekrar Dene"
                  onPrimary={() => loadStop(stop)}
                  secondaryLabel="Durak Değiştir"
                  secondaryIcon={MapPin}
                  onSecondary={() => setPickerOpen(true)}
                />
                <Text style={styles.noBusSection}>Bu duraktan geçen hatlar</Text>
              </>
            ) : null}
            {rows.map((row) => (
              <Pressable
                key={row.key}
                style={styles.row}
                onPress={() => router.push(`/line/${row.code}`)}
              >
                <View style={[styles.badge, { backgroundColor: row.color }]}>
                  <Text style={styles.badgeText}>{row.code}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {row.headSign || `Hat ${row.code}`}
                  </Text>
                  {row.role ? (
                    <Text style={styles.rowRole}>
                      {row.role === 'origin' ? 'Bu durak hattın başlangıcı' : 'Bu durak hattın sonu'}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.etaWrap}>
                  {row.eta != null ? (
                    <>
                      <Text style={styles.etaValue}>{Math.round(row.eta)}</Text>
                      <Text style={styles.etaUnit}>dk</Text>
                    </>
                  ) : (
                    <Text style={styles.etaNone}>—</Text>
                  )}
                </View>
                <ChevronRight size={15} color={colors.dim} />
              </Pressable>
            ))}
            {!rows.length && !loading && !error && updatedAt != null ? (
              <NoBusState
                title="Bu durakta hat yok"
                description="Bu duraktan geçen bir ETUS hattı bulunamadı. Başka bir durak seçmeyi deneyebilirsin."
                primaryLabel="Durak Değiştir"
                primaryIcon={MapPin}
                onPrimary={() => setPickerOpen(true)}
              />
            ) : null}
          </ScrollView>
        </>
      )}

      <Modal
        visible={pickerOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPickerOpen(false)} />
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 12 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Durak seç</Text>
              <Pressable onPress={() => setPickerOpen(false)} hitSlop={10}>
                <X size={18} color={colors.text} />
              </Pressable>
            </View>
            <View style={styles.searchWrap}>
              <Search size={15} color={colors.muted} />
              <TextInput
                style={styles.searchInput}
                value={stopQuery}
                onChangeText={setStopQuery}
                placeholder="Durak adı ara…"
                placeholderTextColor={colors.muted}
                autoFocus
              />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 10 }}>
              {pickerStops.map((s) => (
                <Pressable
                  key={s.id}
                  style={styles.pickerRow}
                  onPress={() => {
                    setStop(s);
                    setPickerOpen(false);
                    setStopQuery('');
                  }}
                >
                  <MapPin size={15} color={colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickerName}>{s.name}</Text>
                    <Text style={styles.pickerSub}>
                      {(s.routes || []).slice(0, 5).join(', ')}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  mutedText: { color: colors.muted, fontSize: 12.5 },
  stopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 14,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  stopName: { color: colors.text, fontSize: 14, fontWeight: '800' },
  stopSub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border
  },
  smallBtnText: { color: colors.text, fontSize: 11, fontWeight: '600' },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 10
  },
  toolbarText: { color: colors.dim, fontSize: 10.5 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  refreshText: { color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.3)',
    backgroundColor: 'rgba(248,113,113,0.08)'
  },
  errorText: { flex: 1, color: '#FCA5A5', fontSize: 11.5, fontWeight: '600' },
  errorRetry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.text
  },
  errorRetryText: { color: colors.bg, fontSize: 10.5, fontWeight: '800' },
  list: { paddingHorizontal: 14, gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  badge: { minWidth: 42, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 9, alignItems: 'center' },
  badgeText: { color: colors.white, fontSize: 12.5, fontWeight: '800' },
  rowTitle: { color: colors.text, fontSize: 13, fontWeight: '600' },
  rowRole: { color: colors.muted, fontSize: 10.5, marginTop: 2 },
  etaWrap: { flexDirection: 'row', alignItems: 'baseline', gap: 2, minWidth: 40, justifyContent: 'flex-end' },
  etaValue: { color: colors.text, fontSize: 16, fontWeight: '800' },
  etaUnit: { color: colors.muted, fontSize: 10 },
  etaNone: { color: colors.dim, fontSize: 14 },
  noBusSection: { color: colors.muted, fontSize: 11.5, fontWeight: '600', marginTop: 4 },
  emptyText: { color: colors.muted, fontSize: 12.5, textAlign: 'center', paddingVertical: 20 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalSheet: {
    maxHeight: '78%',
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
    padding: 16
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  modalTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 46,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    paddingHorizontal: 12,
    marginBottom: 8
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 0 },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle
  },
  pickerName: { color: colors.text, fontSize: 13, fontWeight: '600' },
  pickerSub: { color: colors.muted, fontSize: 10.5, marginTop: 1 }
});
