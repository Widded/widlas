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
import { allStopsDB } from '../data/db';
import { getNearestBus } from '../services/kentkart';
import { haversineMeters } from '../lib/liveEta';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const CARD_BG = '#141518';
const CARD_INNER = '#1C1C20';
const CARD_BORDER = 'rgba(255,255,255,0.07)';
const MUTED = '#9A9AA2';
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
  const [showAllOthers, setShowAllOthers] = useState(false);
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
    setShowAllOthers(false);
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
  const visibleOthers = showAllOthers ? others : others.slice(0, 2);
  const initialLoading = loading && updatedAt == null && !error;
  const routeCodes = stop ? [...new Set(stop.routes || [])] : [];
  const progress = hero
    ? hero.stopDiff != null
      ? Math.max(0.16, Math.min(0.86, 1 - hero.stopDiff / 12))
      : 0.5
    : 0.5;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={({ pressed }) => [styles.headerBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Geri"
        >
          <ChevronLeft size={24} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.headerTitle}>Nerede?</Text>
          <Text style={styles.headerSub}>Otobüs varışlarını takip et</Text>
        </View>
        <Pressable
          onPress={() => (stop ? loadStop(stop, false, true) : requestLocation())}
          style={({ pressed }) => [styles.headerBtn, pressed && styles.pressed]}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Yaklaşan araçları yenile"
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.text} />
          ) : (
            <RefreshCw size={20} color={colors.text} />
          )}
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
              <MapPin size={24} color="#E4E4E7" />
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
              <MapPin size={23} color="#F4F4F5" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.stopEyebrow}>
                {selectedStopId ? 'Seçili Durak' : 'En Yakın Durak'}
              </Text>
              <Text style={styles.stopName} numberOfLines={1}>
                {stop.name}
              </Text>
              <Text style={styles.stopSub} numberOfLines={1}>
                {stopDistance != null ? `${fmtDist(stopDistance)} uzaklıkta · ` : ''}
                Değiştirmek için dokun
              </Text>
            </View>
            <ChevronRight size={20} color={MUTED} />
          </Pressable>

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
                <View style={styles.heroCard}>
                  <View style={styles.heroTop}>
                    <View style={styles.heroBadge}>
                      <Text style={styles.heroBadgeText}>{hero.code}</Text>
                    </View>
                    <Text style={styles.heroDest} numberOfLines={2}>
                      {hero.dest}
                    </Text>
                    <View style={styles.heroEtaBox}>
                      <Text style={styles.heroEtaNum}>
                        {hero.eta <= 0 ? '<1' : hero.eta}
                      </Text>
                      <Text style={styles.heroEtaUnit}>dk</Text>
                    </View>
                  </View>

                  <View style={styles.trackBlock}>
                    <View style={styles.track}>
                      <View style={styles.trackBase} />
                      <View style={[styles.trackFill, { width: `${progress * 100}%` }]} />
                      <View style={styles.trackDot} />
                      <View
                        style={[
                          styles.trackBus,
                          { left: `${progress * 100}%` }
                        ]}
                      >
                        <Bus size={21} color="#F4F4F5" />
                      </View>
                    </View>
                    <View style={styles.trackLabels}>
                      <Text style={styles.trackLabel} numberOfLines={1}>
                        {stopsTextOf(hero.stopDiff) || 'Otobüs yolda'}
                      </Text>
                      <Text style={styles.trackLabel}>Durağa varış</Text>
                    </View>
                  </View>

                  <Pressable
                    style={({ pressed }) => [styles.mapBtn, pressed && styles.mapBtnPressed]}
                    onPress={() => openLiveMap(hero)}
                    accessibilityRole="button"
                    accessibilityLabel={`${hero.code} ${hero.dest}. Haritada gör`}
                  >
                    <MapIcon size={21} color="#F4F4F5" />
                    <Text style={styles.mapBtnText}>Haritada gör</Text>
                    <ChevronRight size={18} color={MUTED} />
                  </Pressable>
                </View>

                {others.length > 0 ? (
                  <View style={styles.othersSection}>
                    <View style={styles.sectionHead}>
                      <Text style={styles.sectionTitle}>Sıradaki Araçlar</Text>
                      {others.length > 2 ? (
                        <Pressable
                          style={({ pressed }) => [styles.allBtn, pressed && styles.pressed]}
                          onPress={() => setShowAllOthers((v) => !v)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={
                            showAllOthers ? 'Daha az araç göster' : 'Tüm araçları göster'
                          }
                        >
                          <Text style={styles.allBtnText}>
                            {showAllOthers ? 'Daha az' : 'Tümünü gör'}
                          </Text>
                          <ChevronRight
                            size={17}
                            color={MUTED}
                            style={showAllOthers ? { transform: [{ rotate: '-90deg' }] } : null}
                          />
                        </Pressable>
                      ) : null}
                    </View>

                    {visibleOthers.map((row) => (
                      <Pressable
                        key={row.key}
                        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                        onPress={() => openLiveMap(row)}
                        accessibilityRole="button"
                        accessibilityLabel={`${row.code} ${row.dest}, ${
                          row.eta <= 0 ? '1 dakikadan az' : `${row.eta} dakika`
                        }. Haritada gör`}
                      >
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{row.code}</Text>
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
                          <Text style={styles.etaChipText}>
                            {row.eta <= 0 ? '<1' : row.eta} dk
                          </Text>
                        </View>
                        <ChevronRight size={19} color={MUTED} />
                      </Pressable>
                    ))}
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
                    <Text style={styles.routesTitle}>Bu duraktan geçen hatlar</Text>
                    <View style={styles.routeChips}>
                      {routeCodes.map((code) => (
                        <Pressable
                          key={code}
                          style={({ pressed }) => [styles.routeChip, pressed && styles.pressed]}
                          onPress={() => openLiveMap({ code, direction: undefined })}
                          accessibilityRole="button"
                          accessibilityLabel={`${code} hattını haritada gör`}
                        >
                          <Text style={styles.routeChipCode}>{code}</Text>
                          <Text style={styles.routeChipText}>Haritada gör</Text>
                        </Pressable>
                      ))}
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
                  <LocateFixed size={15} color="#E4E4E7" />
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
                      <MapPin size={15} color={selected ? '#86EFAC' : MUTED} />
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
  root: { flex: 1, backgroundColor: '#09090B' },
  pressed: { opacity: 0.82 },
  offlineWrap: { paddingHorizontal: 16, paddingBottom: 8 },

  // Üst başlık
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingBottom: 14
  },
  headerBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: 1,
    borderColor: CARD_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  headerTitle: { color: '#FAFAFA', fontSize: 27, fontWeight: '800', letterSpacing: -0.5 },
  headerSub: { color: MUTED, fontSize: 13, fontWeight: '500', marginTop: 1 },

  // Durak yokken
  locationWrap: { paddingHorizontal: 16, paddingTop: 8 },
  locationCard: {
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 26,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD_BG
  },
  locationIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  locationTitle: { color: '#FAFAFA', fontSize: 19, fontWeight: '800' },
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
    backgroundColor: '#FAFAFA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  locationPrimaryText: { color: '#09090B', fontSize: 13, fontWeight: '800' },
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
  locationSecondaryText: { color: '#FAFAFA', fontSize: 13, fontWeight: '700' },

  // Durak kartı
  stopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    marginHorizontal: 16,
    marginBottom: 4,
    paddingHorizontal: 16,
    paddingVertical: 15,
    minHeight: 90,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD_BG
  },
  stopCardPressed: { backgroundColor: '#1A1A1E' },
  stopPin: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  stopEyebrow: { color: MUTED, fontSize: 12, fontWeight: '500' },
  stopName: { color: '#FAFAFA', fontSize: 20, fontWeight: '800', marginTop: 2, lineHeight: 24 },
  stopSub: { color: MUTED, fontSize: 12.5, marginTop: 2 },

  board: { paddingHorizontal: 16, paddingTop: 2 },
  boardBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
    paddingVertical: 7,
    minHeight: 30
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: LIVE_GREEN },
  statusLabel: { color: MUTED, fontSize: 11.5, fontWeight: '700' },
  statusTime: { flex: 1, color: MUTED, fontSize: 11.5, fontWeight: '500' },
  inlineError: {
    color: '#FCA5A5',
    fontSize: 11.5,
    fontWeight: '600',
    paddingHorizontal: 2,
    paddingBottom: 6
  },

  // İlk araç kartı
  heroCard: {
    padding: 16,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD_BG,
    overflow: 'hidden'
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  heroBadge: {
    minWidth: 56,
    height: 56,
    paddingHorizontal: 10,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    flexShrink: 0
  },
  heroBadgeText: { color: '#FAFAFA', fontSize: 20, fontWeight: '800' },
  heroDest: {
    flex: 1,
    color: '#FAFAFA',
    fontSize: 21,
    fontWeight: '800',
    lineHeight: 26,
    marginTop: 3
  },
  heroEtaBox: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
    marginLeft: 4
  },
  heroEtaNum: {
    color: '#FAFAFA',
    fontSize: 58,
    fontWeight: '900',
    letterSpacing: -2,
    lineHeight: 62
  },
  heroEtaUnit: { color: '#FAFAFA', fontSize: 16, fontWeight: '800' },

  trackBlock: { marginTop: 12 },
  track: {
    height: 26,
    position: 'relative',
    marginHorizontal: 4
  },
  trackBase: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 10,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#2D2D33'
  },
  trackFill: {
    position: 'absolute',
    left: 0,
    top: 10,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E4E4E7'
  },
  trackDot: {
    position: 'absolute',
    right: -4,
    top: 6.5,
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: '#E4E4E7'
  },
  trackBus: {
    position: 'absolute',
    top: -2,
    width: 30,
    height: 30,
    marginLeft: -15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CARD_BG
  },
  trackLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingHorizontal: 2
  },
  trackLabel: { color: MUTED, fontSize: 12.5, fontWeight: '500' },

  mapBtn: {
    marginTop: 14,
    height: 56,
    borderRadius: 18,
    backgroundColor: CARD_INNER,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 16,
    paddingRight: 14
  },
  mapBtnPressed: { backgroundColor: '#242429' },
  mapBtnText: { flex: 1, color: '#FAFAFA', fontSize: 16, fontWeight: '700' },

  // Sıradaki araçlar
  othersSection: { marginTop: 24, gap: 10 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 2
  },
  sectionTitle: { color: '#FAFAFA', fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  allBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 36 },
  allBtnText: { color: MUTED, fontSize: 13.5, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 76,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD_BG
  },
  rowPressed: { backgroundColor: '#1C1C21' },
  badge: {
    minWidth: 48,
    height: 48,
    paddingHorizontal: 8,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    flexShrink: 0
  },
  badgeText: { color: '#FAFAFA', fontSize: 17, fontWeight: '800' },
  rowDest: { color: '#FAFAFA', fontSize: 15.5, fontWeight: '700' },
  rowSub: { color: MUTED, fontSize: 12.5, fontWeight: '500', marginTop: 3 },
  etaChip: {
    minWidth: 56,
    height: 38,
    paddingHorizontal: 10,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)'
  },
  etaChipText: { color: '#FAFAFA', fontSize: 14, fontWeight: '800' },

  // Boş durum
  emptyCard: {
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 28,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD_BG
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 11
  },
  emptyTitle: { color: '#FAFAFA', fontSize: 17, fontWeight: '800' },
  emptySub: {
    color: MUTED,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 280
  },
  routesBlock: { marginTop: 22, gap: 10, paddingHorizontal: 2 },
  routesTitle: { color: '#FAFAFA', fontSize: 17, fontWeight: '700' },
  routeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  routeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 46,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD_BG
  },
  routeChipCode: {
    minWidth: 36,
    height: 30,
    paddingHorizontal: 6,
    borderRadius: 10,
    textAlign: 'center',
    textAlignVertical: 'center',
    lineHeight: 30,
    backgroundColor: 'rgba(255,255,255,0.08)',
    color: '#FAFAFA',
    fontSize: 12,
    fontWeight: '800',
    overflow: 'hidden'
  },
  routeChipText: { color: MUTED, fontSize: 12, fontWeight: '600' },

  // Durak seçici
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  modalBackdropPress: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  modalSheet: {
    maxHeight: '82%',
    backgroundColor: '#111113',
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
  modalTitle: { color: '#FAFAFA', fontSize: 21, fontWeight: '800' },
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
  modalSearchInput: { flex: 1, color: '#FAFAFA', fontSize: 14.5, paddingVertical: 0 },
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
  pickerIconNearest: { backgroundColor: 'rgba(255,255,255,0.08)' },
  pickerName: { color: '#FAFAFA', fontSize: 14, fontWeight: '600' },
  pickerSub: { color: MUTED, fontSize: 11, fontWeight: '500', marginTop: 2 },
  pickerDist: { color: MUTED, fontSize: 11.5, fontWeight: '600' },
  pickerEmpty: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  pickerEmptyText: { color: MUTED, fontSize: 13, textAlign: 'center' }
});
