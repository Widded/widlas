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
import { getNearestBus } from '../services/kentkart';
import { getLineColor, getLineInk } from '../lib/lineColors';
import { haversineMeters } from '../lib/liveEta';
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
          plate: String(bus.plate || bus.plateNumber || '').trim()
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
  const heroColor = hero ? getLineColor(hero.code, etusLines[hero.code]?.color) : MINT;

  return (
    <View style={styles.root}>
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
          <Pressable
            style={({ pressed }) => [styles.stopCard, pressed && styles.stopCardPressed]}
            onPress={openPicker}
            accessibilityRole="button"
            accessibilityLabel={`Durak: ${stop.name}. Durak değiştir`}
          >
            <View style={styles.stopPin}>
              <MapPin size={19} color={MINT_BRIGHT} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.stopEyebrow}>
                {selectedStopId ? 'SEÇİLİ DURAK' : 'EN YAKIN DURAK'}
              </Text>
              <Text style={styles.stopName} numberOfLines={2}>
                {stop.name}
              </Text>
              <Text style={styles.stopSub} numberOfLines={1}>
                {stopDistance != null ? `${fmtDist(stopDistance)} uzakta` : 'Durak'}
              </Text>
            </View>
            <View style={styles.changePill}>
              <Text style={styles.changePillText}>Değiştir</Text>
            </View>
          </Pressable>

          <View style={styles.statusRow}>
            <View style={[styles.statusDot, offline && { backgroundColor: '#FBBF24' }]} />
            <Text style={styles.statusLabel}>{offline ? 'Çevrimdışı' : 'Canlı'}</Text>
            <Text style={styles.statusTime} numberOfLines={1} accessibilityLiveRegion="polite">
              {updatedAt
                ? `· ${fmtTime(updatedAt)}`
                : loading
                  ? '· Güncelleniyor…'
                  : '· Bağlanıyor…'}
            </Text>
            <Pressable
              onPress={() => (stop ? loadStop(stop, false, true) : requestLocation())}
              style={({ pressed }) => [styles.refreshAction, pressed && styles.pressed]}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Yaklaşan araçları yenile"
            >
              {loading ? (
                <ActivityIndicator size="small" color={MUTED} />
              ) : (
                <RefreshCw size={14} color={SUBTLE} />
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
                onRefresh={() => loadStop(stop, false, true)}
                tintColor={MUTED}
                colors={[MUTED]}
              />
            }
          >
            {initialLoading ? (
              <SkeletonList count={3} />
            ) : error && updatedAt == null ? (
              <ErrorState message={error} onRetry={() => loadStop(stop)} />
            ) : hero ? (
              <>
                <View style={styles.heroCard}>
                  <View style={styles.heroTop}>
                    <View style={[styles.heroBadge, { backgroundColor: heroColor }]}>
                      <Text style={[styles.heroBadgeText, { color: getLineInk(heroColor) }]}>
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

                  <View style={styles.heroInfoRow}>
                    <View style={styles.heroStopsWrap}>
                      <Bus size={14} color={MUTED} />
                      <Text style={styles.heroStops} numberOfLines={1}>
                        {stopsTextOf(hero.stopDiff) || 'Yaklaşıyor'}
                      </Text>
                    </View>
                    {hero.plate ? (
                      <Text style={styles.heroPlate} numberOfLines={1}>
                        {hero.plate}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.heroDivider} />

                  <Pressable
                    style={({ pressed }) => [styles.mapBtn, pressed && styles.mapBtnPressed]}
                    onPress={() => openLiveMap(hero)}
                    accessibilityRole="button"
                    accessibilityLabel={`${hero.code} ${hero.dest}. Canlı haritada gör`}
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
                      <View style={styles.countPill}>
                        <Text style={styles.countText}>{others.length}</Text>
                      </View>
                    </View>

                    {others.map((row) => {
                      const c = getLineColor(row.code, etusLines[row.code]?.color);
                      return (
                        <Pressable
                          key={row.key}
                          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                          onPress={() => openLiveMap(row)}
                          accessibilityRole="button"
                          accessibilityLabel={`${row.code} ${row.dest}, ${
                            row.eta <= 0 ? '1 dakikadan az' : `${row.eta} dakika`
                          }. Canlı haritada gör`}
                        >
                          <View style={[styles.badge, { backgroundColor: c }]}>
                            <Text style={[styles.badgeText, { color: getLineInk(c) }]}>
                              {row.code}
                            </Text>
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.rowDest} numberOfLines={2}>
                              {row.dest}
                            </Text>
                            <Text style={styles.rowSub} numberOfLines={1}>
                              {[stopsTextOf(row.stopDiff), row.plate]
                                .filter(Boolean)
                                .join(' · ') || 'Yaklaşıyor'}
                            </Text>
                          </View>
                          <View style={styles.etaChip}>
                            <Text style={styles.etaChipText}>
                              {row.eta <= 0 ? '<1' : row.eta} dk
                            </Text>
                          </View>
                          <ChevronRight size={16} color={MUTED} />
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </>
            ) : updatedAt != null ? (
              <>
                <View style={styles.emptyCard}>
                  <View style={styles.emptyIcon}>
                    <Bus size={22} color={MUTED} />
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
                            onPress={() => openLiveMap({ code })}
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
                            <Text style={styles.routeChipText}>Canlı haritada gör</Text>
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
  headerBack: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: 1,
    borderColor: CARD_BORDER,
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
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(45,212,191,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(45,212,191,0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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

  // Canlı durum satırı
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 8,
    minHeight: 40
  },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: LIVE_GREEN },
  statusLabel: { color: TEXT, fontSize: 12, fontWeight: '700' },
  statusTime: { flex: 1, color: MUTED, fontSize: 12, fontWeight: '500' },
  refreshAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 4
  },
  refreshActionText: { color: SUBTLE, fontSize: 12, fontWeight: '600' },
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
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 4,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  heroBadge: {
    minWidth: 52,
    height: 48,
    paddingHorizontal: 8,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  heroBadgeText: { fontSize: 16, fontWeight: '900' },
  heroEyebrow: {
    color: MINT_BRIGHT,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.7
  },
  heroDest: { color: TEXT, fontSize: 17.5, fontWeight: '800', lineHeight: 21, marginTop: 2 },
  heroEtaBox: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
    marginLeft: 4,
    flexShrink: 0
  },
  heroEtaNum: { color: TEXT, fontSize: 40, fontWeight: '900', letterSpacing: -1.2, lineHeight: 42 },
  heroEtaUnit: { color: SUBTLE, fontSize: 12, fontWeight: '700' },

  heroInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 13
  },
  heroStopsWrap: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  heroStops: { color: SUBTLE, fontSize: 12, fontWeight: '600' },
  heroPlate: { color: MUTED, fontSize: 12, fontWeight: '600', letterSpacing: 0.2 },

  heroDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.07)', marginTop: 11 },
  mapBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2
  },
  mapBtnPressed: { opacity: 0.78 },
  mapBtnText: { flex: 1, color: MINT_BRIGHT, fontSize: 13, fontWeight: '700' },

  // Sıradaki araçlar
  othersSection: { marginTop: 18, gap: 9 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 2
  },
  sectionTitle: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8
  },
  countPill: {
    minWidth: 24,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    backgroundColor: PILL_BG,
    alignItems: 'center',
    justifyContent: 'center'
  },
  countText: { color: SUBTLE, fontSize: 11, fontWeight: '700' },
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
