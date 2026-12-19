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
  RefreshCw,
  MapPin,
  Search,
  X,
  ChevronRight,
  Check,
  Bus
} from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { OfflineBanner, ErrorState, SkeletonList, NoBusState } from '../components/StateViews';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { etusLines, allStopsDB } from '../data/db';
import { getNearestBus } from '../services/kentkart';
import { getLineColor } from '../lib/lineColors';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const LIVE_GREEN = '#22C55E';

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

// Hat renginin üzerine okunaklı (siyah/beyaz) yazı rengi seç.
const relLuminance = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
};

const inkFor = (hex) => {
  const L = relLuminance(hex);
  const white = 1.05 / (L + 0.05);
  const dark = (L + 0.05) / (0.05 + 0.0035);
  return dark >= white ? '#0A0D12' : '#FFFFFF';
};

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

const fmtDistance = (m) => {
  if (m == null || !Number.isFinite(m)) return '';
  if (m >= 1000) return `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  return `${Math.round(m)} m`;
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
  const { liveLocation, requestLocation } = useApp();

  const [stop, setStop] = useState(() =>
    stopIdParam && allStopsDB[String(stopIdParam)] ? allStopsDB[String(stopIdParam)] : null
  );
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [stopQuery, setStopQuery] = useState('');
  const [showAllOthers, setShowAllOthers] = useState(false);
  const offline = useNetworkStatus();
  const silentInFlightRef = useRef(false);

  const loadStop = useCallback(async (targetStop, silent = false, soft = false) => {
    if (!targetStop) return;
    if (silent) {
      if (silentInFlightRef.current) return;
      silentInFlightRef.current = true;
    }
    if (!silent) {
      setLoading(true);
      setError('');
    }
    if (!silent && !soft) {
      setUpdatedAt(null);
      setRows(
        fallbackRoutes(targetStop).map((route) => ({
          key: `${route.displayRouteCode}_${route.direction}`,
          code: route.displayRouteCode,
          direction: route.direction,
          headSign: route.headSign,
          eta: null,
          stopDiff: null,
          plate: '',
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
            ? Math.max(0, Math.round(Number(bus.timeDiff)))
            : null;
        const stopDiffRaw = Number(bus?.stopDiff);
        const stopDiff = Number.isFinite(stopDiffRaw) && stopDiffRaw > 0 ? stopDiffRaw : null;
        const plate = String(bus?.plateNumber || bus?.plate || '').trim();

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
          stopDiff,
          plate,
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
      setError('');
    } catch (e) {
      setError(
        e?.message === 'api-origin-missing'
          ? 'Canlı veri adresi tanımlı değil (EXPO_PUBLIC_API_ORIGIN).'
          : 'Canlı veri alınamadı. İnternetini kontrol edip tekrar dene.'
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

  // Durak değişince önceki listeyi temizle ve yükle; odaktayken 5 sn'de bir sessiz yenile
  useEffect(() => {
    if (!stop || !isFocused) return undefined;
    setShowAllOthers(false);
    loadStop(stop);
    const timer = setInterval(() => loadStop(stop, true), 5000);
    return () => clearInterval(timer);
  }, [stop, loadStop, isFocused]);

  const distanceToStop = distanceMeters(liveLocation, stop);
  const liveRows = useMemo(() => rows.filter((row) => row.eta != null), [rows]);
  const otherRows = useMemo(() => rows.filter((row) => row.eta == null), [rows]);
  const visibleOthers = showAllOthers ? otherRows : otherRows.slice(0, 4);
  const initialLoading = loading && updatedAt == null && !error;
  const isEmpty = !rows.length && !loading && !error && updatedAt != null;

  const pickerStops = useMemo(() => {
    const q = normalize(stopQuery);
    if (q) {
      return ALL_STOPS.map((s) => ({
        s,
        pos: normalize(s.name).indexOf(q) >= 0 ? 0 : 1
      }))
        .filter(({ s }) => normalize(s.fullName || s.name).includes(q))
        .sort((a, b) => a.pos - b.pos || a.s.name.localeCompare(b.s.name, 'tr'))
        .slice(0, 50)
        .map(({ s }) => s);
    }
    if (liveLocation) {
      return ALL_STOPS.map((s) => ({ s, d: distanceMeters(liveLocation, s) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 30)
        .map(({ s }) => s);
    }
    return [...ALL_STOPS].sort((a, b) => a.name.localeCompare(b.name, 'tr')).slice(0, 40);
  }, [stopQuery, liveLocation]);

  const pickStop = (nextStop) => {
    if (!nextStop) return;
    setStop(nextStop);
    setPickerOpen(false);
    setStopQuery('');
  };

  const renderRow = (row, live) => {
    const dest = destOf(row.headSign) || `Hat ${row.code}`;
    const subParts = [];
    if (live) {
      if (row.role === 'origin') subParts.push('Başlangıç durağı');
      else if (row.role === 'terminus') subParts.push('Son durak');
      if (row.stopDiff != null) subParts.push(`${row.stopDiff} durak ötede`);
      if (row.plate) subParts.push(row.plate);
    } else if (row.role === 'origin') {
      subParts.push('Bu duraktan kalkıyor');
    } else if (row.role === 'terminus') {
      subParts.push('Bu durakta bitiyor');
    }
    const a11yEta = live ? `${row.eta} dakika` : 'şu an canlı araç yok';
    return (
      <Pressable
        key={row.key}
        onPress={() => router.push(`/line/${row.code}`)}
        accessibilityRole="button"
        accessibilityLabel={`${row.code} hattı, ${dest}, ${a11yEta}`}
        style={({ pressed }) => [
          styles.row,
          live ? styles.rowLive : styles.rowMuted,
          pressed && styles.rowPressed
        ]}
      >
        <View style={[styles.badge, { backgroundColor: row.color }]}>
          <Text style={[styles.badgeText, { color: inkFor(row.color) }]} numberOfLines={1}>
            {row.code}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={[styles.rowDest, !live && styles.rowDestMuted]}
            numberOfLines={2}
          >
            {dest}
          </Text>
          {subParts.length > 0 ? (
            <Text style={styles.rowSub} numberOfLines={1}>
              {subParts.join(' · ')}
            </Text>
          ) : null}
        </View>
        {live ? (
          <View style={styles.etaBlock}>
            <Text style={styles.etaValue}>{row.eta}</Text>
            <Text style={styles.etaUnit}>dk</Text>
          </View>
        ) : (
          <Text style={styles.noLiveText}>canlı yok</Text>
        )}
        <ChevronRight size={16} color={colors.dim} />
      </Pressable>
    );
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title="Durakta Ne Var?" subtitle="KENTKART · CANLI" />

      {offline && (
        <View style={styles.offlineWrap}>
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
            <Pressable
              onPress={() => setPickerOpen(true)}
              style={({ pressed }) => [styles.stopMain, pressed && styles.rowPressed]}
              accessibilityRole="button"
              accessibilityLabel={`Durak: ${stop.name}. Durak değiştir`}
            >
              <View style={styles.iconWrap}>
                <MapPin size={18} color={colors.blue} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.stopName} numberOfLines={2}>
                  {stop.name}
                </Text>
                <View style={styles.stopMetaRow}>
                  {distanceToStop != null ? (
                    <Text style={styles.stopMeta}>{fmtDistance(distanceToStop)} uzakta</Text>
                  ) : null}
                  {distanceToStop != null ? <View style={styles.metaDot} /> : null}
                  <Text style={[styles.stopMeta, styles.stopChange]}>Durak değiştir</Text>
                </View>
              </View>
              <ChevronRight size={18} color={colors.dim} />
            </Pressable>
            <View style={styles.cardDivider} />
            <View style={styles.liveBar}>
              <View style={[styles.liveDot, offline && { backgroundColor: '#FBBF24' }]} />
              <Text style={styles.liveLabel}>{offline ? 'Çevrimdışı' : 'Canlı'}</Text>
              <Text style={styles.liveTime} numberOfLines={1} accessibilityLiveRegion="polite">
                {updatedAt
                  ? `Son güncelleme ${new Date(updatedAt).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit'
                    })}`
                  : 'Güncelleniyor…'}
              </Text>
              <Pressable
                onPress={() => loadStop(stop, false, true)}
                hitSlop={8}
                style={({ pressed }) => [styles.refreshBtn, pressed && styles.refreshBtnPressed]}
                accessibilityRole="button"
                accessibilityLabel="Canlı verileri yenile"
              >
                {loading ? (
                  <ActivityIndicator size="small" color={colors.muted} />
                ) : (
                  <RefreshCw size={16} color={colors.muted} />
                )}
              </Pressable>
            </View>
          </View>

          {error ? (
            <View style={styles.errorWrap}>
              <ErrorState message={error} onRetry={() => loadStop(stop, false, true)} />
            </View>
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 28 }]}
            refreshControl={
              <RefreshControl
                refreshing={loading && updatedAt != null}
                onRefresh={() => loadStop(stop, false, true)}
                tintColor={colors.muted}
                colors={[colors.muted]}
              />
            }
          >
            {initialLoading ? (
              <SkeletonList count={5} />
            ) : isEmpty ? (
              <NoBusState
                title="Bu durakta hat yok"
                description="Bu duraktan geçen bir ETUS hattı bulunamadı. Başka bir durak seçmeyi deneyebilirsin."
                primaryLabel="Durak Değiştir"
                primaryIcon={MapPin}
                onPrimary={() => setPickerOpen(true)}
              />
            ) : (
              <>
                <View style={styles.section}>
                  <View style={styles.sectionHead}>
                    <View style={styles.sectionTitleWrap}>
                      <View style={styles.liveDotSmall} />
                      <Text style={styles.sectionTitle}>Yaklaşan otobüsler</Text>
                    </View>
                    {liveRows.length > 0 ? (
                      <View style={styles.countPill}>
                        <Text style={styles.countText}>{liveRows.length}</Text>
                      </View>
                    ) : null}
                  </View>
                  {liveRows.length > 0 ? (
                    <View style={styles.rows}>{liveRows.map((row) => renderRow(row, true))}</View>
                  ) : (
                    <View style={styles.emptyLive}>
                      <View style={styles.emptyLiveIcon}>
                        <Bus size={20} color={colors.muted} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.emptyLiveTitle}>Yaklaşan canlı otobüs görünmüyor</Text>
                        <Text style={styles.emptyLiveSub}>
                          Liste 5 saniyede bir otomatik güncelleniyor.
                        </Text>
                      </View>
                    </View>
                  )}
                </View>

                {otherRows.length > 0 ? (
                  <View style={styles.section}>
                    <View style={styles.sectionHead}>
                      <Text style={styles.sectionTitleMuted}>Duraktan geçen diğer hatlar</Text>
                      <View style={[styles.countPill, styles.countPillMuted]}>
                        <Text style={styles.countTextMuted}>{otherRows.length}</Text>
                      </View>
                    </View>
                    <View style={styles.rows}>
                      {visibleOthers.map((row) => renderRow(row, false))}
                    </View>
                    {otherRows.length > 4 ? (
                      <Pressable
                        onPress={() => setShowAllOthers((v) => !v)}
                        style={({ pressed }) => [styles.moreBtn, pressed && styles.rowPressed]}
                        accessibilityRole="button"
                      >
                        <Text style={styles.moreBtnText}>
                          {showAllOthers
                            ? 'Daha az göster'
                            : `Tümünü göster (${otherRows.length})`}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}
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
          <Pressable
            style={styles.backdropPress}
            onPress={() => setPickerOpen(false)}
            accessibilityLabel="Kapat"
          />
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 12 }]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Durak seç</Text>
                <Text style={styles.modalSub}>
                  {stopQuery
                    ? `${pickerStops.length} sonuç`
                    : liveLocation
                      ? 'Yakınındaki duraklar'
                      : 'Tüm duraklar'}
                </Text>
              </View>
              <Pressable
                style={styles.modalClose}
                onPress={() => setPickerOpen(false)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Kapat"
              >
                <X size={18} color={colors.text} />
              </Pressable>
            </View>
            <View style={styles.searchWrap}>
              <Search size={16} color={colors.muted} />
              <TextInput
                style={styles.searchInput}
                value={stopQuery}
                onChangeText={setStopQuery}
                placeholder="Durak adı ara…"
                placeholderTextColor={colors.muted}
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
                  <X size={15} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.pickerList}
            >
              {pickerStops.map((s) => {
                const selected = stop?.id === s.id;
                const dist = liveLocation ? distanceMeters(liveLocation, s) : null;
                const routeCodes = [...new Set(s.routes || [])].slice(0, 6);
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => pickStop(s)}
                    style={({ pressed }) => [
                      styles.pickerRow,
                      selected && styles.pickerRowSelected,
                      pressed && styles.rowPressed
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${s.name}${dist != null ? `, ${Math.round(dist)} metre` : ''}`}
                  >
                    <View style={[styles.pickerIcon, selected && styles.pickerIconSelected]}>
                      <MapPin size={15} color={selected ? colors.blue : colors.muted} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.pickerName} numberOfLines={1}>
                        {s.name}
                      </Text>
                      {routeCodes.length > 0 ? (
                        <Text style={styles.pickerSub} numberOfLines={1}>
                          {routeCodes.join(' · ')}
                        </Text>
                      ) : null}
                    </View>
                    {dist != null ? <Text style={styles.pickerDist}>{fmtDistance(dist)}</Text> : null}
                    {selected ? <Check size={16} color={colors.blue} /> : null}
                  </Pressable>
                );
              })}
              {pickerStops.length === 0 ? (
                <View style={styles.pickerEmpty}>
                  <Search size={20} color={colors.dim} />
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
  root: { flex: 1, backgroundColor: colors.bg },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  mutedText: { color: colors.muted, fontSize: 12.5 },
  offlineWrap: { paddingHorizontal: 14, paddingBottom: 8 },

  stopCard: {
    marginHorizontal: 14,
    marginBottom: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden'
  },
  stopMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 64
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: 'rgba(96,165,250,0.12)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  stopName: { color: colors.text, fontSize: 17, fontWeight: '800', lineHeight: 21 },
  stopMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  stopMeta: { color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  stopChange: { color: colors.blue },
  metaDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.dim },
  cardDivider: { height: 1, backgroundColor: colors.borderSubtle },
  liveBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 6,
    minHeight: 46
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: LIVE_GREEN },
  liveLabel: { color: colors.text, fontSize: 11.5, fontWeight: '800' },
  liveTime: { flex: 1, color: colors.muted, fontSize: 11, fontWeight: '500', marginLeft: 2 },
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)'
  },
  refreshBtnPressed: { backgroundColor: 'rgba(255,255,255,0.12)' },

  errorWrap: { paddingHorizontal: 14, paddingBottom: 4 },
  list: { paddingHorizontal: 14, paddingTop: 4 },
  section: { marginBottom: 18 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
    minHeight: 22
  },
  sectionTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  liveDotSmall: { width: 6, height: 6, borderRadius: 3, backgroundColor: LIVE_GREEN },
  sectionTitle: {
    color: colors.text,
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase'
  },
  sectionTitleMuted: {
    color: colors.muted,
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase'
  },
  countPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(34,197,94,0.16)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  countText: { color: '#86EFAC', fontSize: 10.5, fontWeight: '800' },
  countPillMuted: { backgroundColor: 'rgba(255,255,255,0.07)' },
  countTextMuted: { color: colors.muted, fontSize: 10.5, fontWeight: '800' },

  rows: { gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 11,
    paddingVertical: 11,
    minHeight: 64,
    borderRadius: 16,
    borderWidth: 1
  },
  rowLive: {
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderColor: 'rgba(255,255,255,0.09)'
  },
  rowMuted: {
    backgroundColor: 'rgba(255,255,255,0.018)',
    borderColor: 'rgba(255,255,255,0.05)',
    minHeight: 56,
    paddingVertical: 9
  },
  rowPressed: { backgroundColor: 'rgba(255,255,255,0.1)' },
  badge: {
    minWidth: 46,
    height: 38,
    paddingHorizontal: 8,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeText: { fontSize: 13.5, fontWeight: '900' },
  rowDest: { color: colors.text, fontSize: 14.5, fontWeight: '700', lineHeight: 19 },
  rowDestMuted: { color: '#D1D5DB', fontSize: 14, fontWeight: '600' },
  rowSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  etaBlock: { flexDirection: 'row', alignItems: 'baseline', gap: 2, minWidth: 42, justifyContent: 'flex-end' },
  etaValue: { color: colors.text, fontSize: 21, fontWeight: '800', letterSpacing: -0.4 },
  etaUnit: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  noLiveText: { color: colors.dim, fontSize: 11, fontWeight: '600' },

  emptyLive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.02)'
  },
  emptyLiveIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyLiveTitle: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  emptyLiveSub: { color: colors.muted, fontSize: 11.5, marginTop: 2 },

  moreBtn: {
    marginTop: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  moreBtnText: { color: colors.text, fontSize: 12.5, fontWeight: '700' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  backdropPress: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  modalSheet: {
    maxHeight: '84%',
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
    marginBottom: 12
  },
  modalTitle: { color: colors.text, fontSize: 19, fontWeight: '800' },
  modalSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  modalClose: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)'
  },
  searchWrap: {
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
  searchInput: { flex: 1, color: colors.text, fontSize: 14.5, paddingVertical: 0 },
  pickerList: { paddingBottom: 8 },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle
  },
  pickerRowSelected: { backgroundColor: 'rgba(96,165,250,0.08)' },
  pickerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)'
  },
  pickerIconSelected: { backgroundColor: 'rgba(96,165,250,0.16)' },
  pickerName: { color: colors.text, fontSize: 14, fontWeight: '600' },
  pickerSub: { color: colors.muted, fontSize: 11, fontWeight: '500', marginTop: 2 },
  pickerDist: { color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  pickerEmpty: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  pickerEmptyText: { color: colors.muted, fontSize: 13, textAlign: 'center' }
});
