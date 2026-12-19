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
  Bus,
  Check,
  ChevronRight,
  Crosshair,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Search,
  X
} from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { OfflineBanner, ErrorState, SkeletonList } from '../components/StateViews';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { etusLines, allStopsDB } from '../data/db';
import { getNearestBus } from '../services/kentkart';
import { getLineColor, getLineInk } from '../lib/lineColors';
import { haversineMeters } from '../lib/liveEta';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const LIVE_GREEN = '#22C55E';
const ACCENT_BLUE = '#93C5FD';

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

const findNearestStop = (pos) => {
  if (!pos) return null;
  let best = null;
  ALL_STOPS.forEach((stop) => {
    const distance = haversineMeters(pos.lat, pos.lon, stop.lat, stop.lon);
    if (!best || distance < best.distance) best = { stop, distance };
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

  const initialStopId =
    params.stopId && allStopsDB[String(params.stopId)] ? String(params.stopId) : null;
  const [selectedStopId, setSelectedStopId] = useState(initialStopId);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [stopQuery, setStopQuery] = useState('');
  const silentInFlightRef = useRef(false);

  const autoStop = useMemo(
    () => (liveLocation ? findNearestStop(liveLocation) : null),
    [liveLocation]
  );
  const stop = selectedStopId ? allStopsDB[selectedStopId] : autoStop?.stop || null;
  const stopDistance =
    stop && liveLocation
      ? haversineMeters(liveLocation.lat, liveLocation.lon, stop.lat, stop.lon)
      : null;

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
      setRows([]);
      setUpdatedAt(null);
    }
    try {
      const json = await getNearestBus({
        stopId: targetStop.id,
        lat: targetStop.lat,
        lng: targetStop.lon
      });
      const parsed = [];
      (json.busList || []).forEach((bus, idx) => {
        const code = String(bus.displayRouteCode || '').trim();
        const etaRaw = Number(bus.timeDiff);
        if (!code || !Number.isFinite(etaRaw) || etaRaw < 0) return;
        const stopDiffRaw = Number(bus.stopDiff);
        const stopDiff =
          Number.isFinite(stopDiffRaw) && stopDiffRaw >= 0 ? Math.round(stopDiffRaw) : null;
        const head = bus.headSign || bus.displayName || '';
        parsed.push({
          key: `${code}_${bus.direction}_${bus.busId || idx}`,
          code,
          direction: String(bus.direction ?? '0'),
          dest: destOf(head) || `Hat ${code}`,
          eta: Math.max(0, Math.round(etaRaw)),
          stopDiff,
          plate: String(bus.plate || bus.plateNumber || '').trim(),
          color: getLineColor(code, etusLines[code]?.color)
        });
      });
      parsed.sort(
        (a, b) =>
          a.eta - b.eta ||
          (a.stopDiff ?? 99) - (b.stopDiff ?? 99) ||
          a.code.localeCompare(b.code, 'tr')
      );
      setRows(parsed);
      setUpdatedAt(Date.now());
      setError('');
    } catch (e) {
      if (!silent) {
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

  // Durak seçiliyken 5 saniyede bir yaklaşan araçları yenile.
  useEffect(() => {
    if (!stop || !isFocused) return undefined;
    loadStop(stop);
    const timer = setInterval(() => loadStop(stop, true), 5000);
    return () => clearInterval(timer);
  }, [stop, isFocused, loadStop]);

  const pickerStops = useMemo(() => {
    const q = normalize(stopQuery.trim());
    const list = q
      ? ALL_STOPS.filter((s) => normalize(s.fullName || s.name).includes(q))
      : ALL_STOPS;
    return list
      .map((s) => ({
        s,
        dist: liveLocation ? haversineMeters(liveLocation.lat, liveLocation.lon, s.lat, s.lon) : null
      }))
      .sort((a, b) => {
        if (q) {
          const ai = normalize(a.s.name).indexOf(q) >= 0 ? 0 : 1;
          const bi = normalize(b.s.name).indexOf(q) >= 0 ? 0 : 1;
          if (ai !== bi) return ai - bi;
        } else if (a.dist != null && b.dist != null) {
          return a.dist - b.dist;
        } else if ((a.dist != null) !== (b.dist != null)) {
          return a.dist != null ? -1 : 1;
        }
        return a.s.name.localeCompare(b.s.name, 'tr');
      })
      .slice(0, 50);
  }, [stopQuery, liveLocation]);

  const openPicker = () => {
    setStopQuery('');
    setPickerOpen(true);
  };

  const pickStop = (id) => {
    setSelectedStopId(id);
    setPickerOpen(false);
    setStopQuery('');
  };

  const openLiveMap = (row) => {
    router.push({
      pathname: '/live-map',
      params: {
        ...(row?.code ? { code: row.code } : {}),
        ...(row?.direction != null ? { direction: String(row.direction) } : {}),
        ...(stop?.id ? { stopId: String(stop.id) } : {})
      }
    });
  };

  const hero = rows[0] || null;
  const others = rows.slice(1);
  const initialLoading = loading && updatedAt == null && !error;
  const routeCodes = stop ? [...new Set(stop.routes || [])] : [];

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Nerede?"
        subtitle="OTOBÜS VARIŞ PANOSU"
        right={
          <Pressable
            style={({ pressed }) => [styles.liveMapBtn, pressed && styles.pressed]}
            onPress={() => openLiveMap(null)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Canlı araç haritasını aç"
          >
            <MapIcon size={15} color={colors.text} />
            <Text style={styles.liveMapBtnText}>Canlı</Text>
          </Pressable>
        }
      />

      {offline ? (
        <View style={styles.offlineWrap}>
          <OfflineBanner text="Çevrimdışısın — yaklaşan araçlar güncellenmiyor." />
        </View>
      ) : null}

      {!stop ? (
        <View style={styles.locationWrap}>
          <View style={styles.locationCard}>
            <View style={styles.locationIcon}>
              <MapPin size={24} color={ACCENT_BLUE} />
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
              <Crosshair size={15} color={colors.bg} />
              <Text style={styles.locationPrimaryText}>Konumumu Kullan</Text>
            </Pressable>
            <Pressable
              onPress={openPicker}
              style={({ pressed }) => [styles.locationSecondary, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Durak seç"
            >
              <MapPin size={15} color={colors.text} />
              <Text style={styles.locationSecondaryText}>Durak Seç</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          <Pressable
            style={({ pressed }) => [styles.stopCard, pressed && styles.stopCardPressed]}
            onPress={openPicker}
            accessibilityRole="button"
            accessibilityLabel={`Durak: ${stop.name}. Durak değiştir`}
          >
            <View style={styles.stopPin}>
              <MapPin size={19} color={ACCENT_BLUE} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.stopEyebrow}>
                {selectedStopId ? 'SEÇİLİ DURAK' : 'EN YAKIN DURAK'}
              </Text>
              <Text style={styles.stopName} numberOfLines={1}>
                {stop.name}
              </Text>
              <Text style={styles.stopSub} numberOfLines={1}>
                {stopDistance != null ? `${fmtDist(stopDistance)} uzakta · ` : ''}
                Değiştirmek için dokun
              </Text>
            </View>
            <View style={styles.stopChangeChip}>
              <Text style={styles.stopChangeText}>Değiştir</Text>
              <ChevronRight size={15} color={colors.muted} />
            </View>
          </Pressable>

          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.board, { paddingBottom: insets.bottom + 24 }]}
            refreshControl={
              <RefreshControl
                refreshing={loading && updatedAt != null}
                onRefresh={() => loadStop(stop, false, true)}
                tintColor={colors.muted}
                colors={[colors.muted]}
              />
            }
          >
            <View style={styles.boardBar}>
              <View style={[styles.statusDot, offline && { backgroundColor: '#FBBF24' }]} />
              <Text style={styles.statusLabel}>{offline ? 'Çevrimdışı' : 'Canlı'}</Text>
              <Text style={styles.statusTime} numberOfLines={1} accessibilityLiveRegion="polite">
                {updatedAt
                  ? `Son güncelleme ${fmtTime(updatedAt)}`
                  : loading
                    ? 'Otobüsler getiriliyor…'
                    : 'Bağlanıyor…'}
              </Text>
              <Pressable
                style={({ pressed }) => [styles.refreshBtn, pressed && styles.refreshBtnPressed]}
                onPress={() => loadStop(stop, false, true)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Yaklaşan araçları yenile"
              >
                {loading ? (
                  <ActivityIndicator size="small" color={colors.muted} />
                ) : (
                  <RefreshCw size={16} color={colors.muted} />
                )}
              </Pressable>
            </View>

            {error && updatedAt != null ? (
              <Text style={styles.inlineError}>{error}</Text>
            ) : null}

            {initialLoading ? (
              <SkeletonList count={3} />
            ) : error && updatedAt == null ? (
              <ErrorState message={error} onRetry={() => loadStop(stop)} />
            ) : hero ? (
              <>
                <Pressable
                  style={({ pressed }) => [styles.heroCard, pressed && styles.heroPressed]}
                  onPress={() => openLiveMap(hero)}
                  accessibilityRole="button"
                  accessibilityLabel={`${hero.code} ${hero.dest}, ${
                    hero.eta <= 0 ? '1 dakikadan az' : `${hero.eta} dakika`
                  }. Canlı haritada gör`}
                >
                  <View style={styles.heroTop}>
                    <View style={[styles.heroBadge, { backgroundColor: hero.color }]}>
                      <Text style={[styles.heroBadgeText, { color: getLineInk(hero.color) }]}>
                        {hero.code}
                      </Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.heroEyebrow}>YAKLAŞAN İLK ARAÇ</Text>
                      <Text style={styles.heroDest} numberOfLines={2}>
                        {hero.dest}
                      </Text>
                    </View>
                    <View style={styles.heroEtaBox}>
                      <Text style={styles.heroEtaNum}>
                        {hero.eta <= 0 ? '<1' : hero.eta}
                      </Text>
                      <Text style={styles.heroEtaUnit}>dk</Text>
                    </View>
                  </View>
                  <View style={styles.heroMetaRow}>
                    <Text style={styles.heroMeta} numberOfLines={1}>
                      {[stopsTextOf(hero.stopDiff), hero.plate].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <View style={styles.heroAction}>
                    <MapIcon size={15} color={ACCENT_BLUE} />
                    <Text style={styles.heroActionText}>Canlı haritada gör</Text>
                    <ChevronRight size={15} color={colors.muted} />
                  </View>
                </Pressable>

                {others.length > 0 ? (
                  <View style={styles.othersSection}>
                    <View style={styles.sectionHead}>
                      <Text style={styles.sectionTitle}>SIRADAKİ ARAÇLAR</Text>
                      <View style={styles.countPill}>
                        <Text style={styles.countText}>{others.length}</Text>
                      </View>
                    </View>
                    {others.map((row) => (
                      <Pressable
                        key={row.key}
                        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                        onPress={() => openLiveMap(row)}
                        accessibilityRole="button"
                        accessibilityLabel={`${row.code} ${row.dest}, ${
                          row.eta <= 0 ? '1 dakikadan az' : `${row.eta} dakika`
                        }. Canlı haritada gör`}
                      >
                        <View style={[styles.badge, { backgroundColor: row.color }]}>
                          <Text style={[styles.badgeText, { color: getLineInk(row.color) }]}>
                            {row.code}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.rowDest} numberOfLines={1}>
                            {row.dest}
                          </Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {[stopsTextOf(row.stopDiff), row.plate].filter(Boolean).join(' · ') ||
                              'Yaklaşıyor'}
                          </Text>
                        </View>
                        <View style={styles.etaChip}>
                          <Text style={styles.etaNum}>{row.eta <= 0 ? '<1' : row.eta}</Text>
                          <Text style={styles.etaUnit}>dk</Text>
                        </View>
                        <ChevronRight size={16} color={colors.dim} />
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </>
            ) : updatedAt != null ? (
              <>
                <View style={styles.emptyCard}>
                  <View style={styles.emptyIcon}>
                    <Bus size={22} color={colors.muted} />
                  </View>
                  <Text style={styles.emptyTitle}>Yaklaşan araç yok</Text>
                  <Text style={styles.emptySub}>
                    Bu durağa yaklaşan canlı otobüs görünmüyor. Pano 5 saniyede bir otomatik
                    güncellenir.
                  </Text>
                </View>
                {routeCodes.length > 0 ? (
                  <View style={styles.routesBlock}>
                    <Text style={styles.sectionTitle}>BU DURAKTAN GEÇEN HATLAR</Text>
                    <View style={styles.routeChips}>
                      {routeCodes.map((code) => {
                        const c = getLineColor(code, etusLines[code]?.color);
                        return (
                          <Pressable
                            key={code}
                            style={({ pressed }) => [styles.routeChip, pressed && styles.pressed]}
                            onPress={() => openLiveMap({ code, direction: undefined })}
                            accessibilityRole="button"
                            accessibilityLabel={`${code} hattını canlı haritada gör`}
                          >
                            <View style={[styles.routeChipBadge, { backgroundColor: c }]}>
                              <Text
                                style={[styles.routeChipBadgeText, { color: getLineInk(c) }]}
                              >
                                {code}
                              </Text>
                            </View>
                            <Text style={styles.routeChipText}>Canlı</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}
              </>
            ) : (
              <SkeletonList count={3} />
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
                <X size={18} color={colors.text} />
              </Pressable>
            </View>

            <View style={styles.modalSearch}>
              <Search size={16} color={colors.muted} />
              <TextInput
                style={styles.modalSearchInput}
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
                  <LocateFixed size={15} color={ACCENT_BLUE} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.pickerName}>Konumuma en yakın durak</Text>
                  {autoStop?.distance != null ? (
                    <Text style={styles.pickerSub}>{fmtDist(autoStop.distance)} uzakta</Text>
                  ) : null}
                </View>
                {!selectedStopId ? <Check size={17} color="#86EFAC" /> : null}
              </Pressable>

              {pickerStops.map(({ s, dist }) => {
                const selected = selectedStopId === s.id;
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
                      <MapPin size={15} color={selected ? '#86EFAC' : colors.muted} />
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
                    {selected ? <Check size={17} color="#86EFAC" /> : null}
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
  pressed: { opacity: 0.82 },
  offlineWrap: { paddingHorizontal: 14, paddingBottom: 8 },

  liveMapBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.05)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  liveMapBtnText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },

  // Durak yokken
  locationWrap: { paddingHorizontal: 14, paddingTop: 8 },
  locationCard: {
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 24,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  locationIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: 'rgba(96,165,250,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  locationTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  locationSub: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 290
  },
  locationPrimary: {
    marginTop: 18,
    width: '100%',
    maxWidth: 300,
    height: 46,
    borderRadius: 999,
    backgroundColor: colors.text,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  locationPrimaryText: { color: colors.bg, fontSize: 12.5, fontWeight: '800' },
  locationSecondary: {
    marginTop: 8,
    width: '100%',
    maxWidth: 300,
    height: 46,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  locationSecondaryText: { color: colors.text, fontSize: 12.5, fontWeight: '700' },

  // Durak kartı
  stopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 74,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.045)'
  },
  stopCardPressed: {
    backgroundColor: 'rgba(255,255,255,0.085)',
    borderColor: 'rgba(255,255,255,0.14)'
  },
  stopPin: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(96,165,250,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  stopEyebrow: {
    color: colors.muted,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.8
  },
  stopName: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 1, lineHeight: 21 },
  stopSub: { color: colors.muted, fontSize: 11.5, marginTop: 1 },
  stopChangeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingLeft: 10,
    paddingRight: 5,
    height: 36,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.06)',
    flexShrink: 0
  },
  stopChangeText: { color: colors.text, fontSize: 11, fontWeight: '700' },

  board: { paddingHorizontal: 14, paddingTop: 2 },
  boardBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 2,
    paddingRight: 0,
    paddingVertical: 6,
    minHeight: 44
  },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: LIVE_GREEN },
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
    paddingHorizontal: 2,
    paddingBottom: 6
  },

  // İlk yaklaşan araç — büyük ETA kartı
  heroCard: {
    padding: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
    backgroundColor: 'rgba(255,255,255,0.05)'
  },
  heroPressed: {
    backgroundColor: 'rgba(255,255,255,0.085)',
    borderColor: 'rgba(255,255,255,0.18)'
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  heroBadge: {
    minWidth: 56,
    height: 48,
    paddingHorizontal: 9,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  heroBadgeText: { fontSize: 16, fontWeight: '900' },
  heroEyebrow: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginTop: 1
  },
  heroDest: { color: colors.text, fontSize: 15.5, fontWeight: '800', lineHeight: 20, marginTop: 2 },
  heroEtaBox: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
    minWidth: 78,
    justifyContent: 'flex-end'
  },
  heroEtaNum: {
    color: colors.text,
    fontSize: 48,
    fontWeight: '900',
    letterSpacing: -1.5,
    lineHeight: 52
  },
  heroEtaUnit: { color: colors.muted, fontSize: 13, fontWeight: '800' },
  heroMetaRow: { marginTop: 8, minHeight: 16 },
  heroMeta: { color: colors.muted, fontSize: 11.5, fontWeight: '500' },
  heroAction: {
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  heroActionText: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '700' },

  othersSection: { marginTop: 18, gap: 8 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 2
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 62,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.03)'
  },
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.085)',
    borderColor: 'rgba(255,255,255,0.14)'
  },
  badge: {
    minWidth: 46,
    height: 38,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeText: { fontSize: 13, fontWeight: '900' },
  rowDest: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rowSub: { color: colors.muted, fontSize: 11.5, marginTop: 2 },
  etaChip: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
    minWidth: 54,
    paddingHorizontal: 9,
    height: 36,
    borderRadius: 12,
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)'
  },
  etaNum: { color: colors.text, fontSize: 15, fontWeight: '900' },
  etaUnit: { color: colors.muted, fontSize: 10, fontWeight: '700' },

  // Boş / hata durumu
  emptyCard: {
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.025)'
  },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10
  },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  emptySub: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 280
  },
  routesBlock: { marginTop: 18, gap: 9, paddingHorizontal: 2 },
  routeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  routeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 44,
    paddingLeft: 5,
    paddingRight: 11,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  routeChipBadge: {
    minWidth: 36,
    height: 26,
    paddingHorizontal: 6,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center'
  },
  routeChipBadgeText: { fontSize: 11, fontWeight: '900' },
  routeChipText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },

  // Durak seçici
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalBackdropPress: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  modalSheet: {
    maxHeight: '82%',
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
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
  modalTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  modalSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  modalClose: {
    width: 44,
    height: 44,
    borderRadius: 15,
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
    minHeight: 56,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle
  },
  pickerRowActive: { backgroundColor: 'rgba(34,197,94,0.08)' },
  pickerIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    flexShrink: 0
  },
  pickerIconNearest: { backgroundColor: 'rgba(96,165,250,0.12)' },
  pickerName: { color: colors.text, fontSize: 14, fontWeight: '600' },
  pickerSub: { color: colors.muted, fontSize: 11, fontWeight: '500', marginTop: 2 },
  pickerDist: { color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  pickerEmpty: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  pickerEmptyText: { color: colors.muted, fontSize: 13, textAlign: 'center' }
});
