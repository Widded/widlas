import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Bookmark,
  Navigation,
  ChevronDown,
  ChevronUp,
  Bus,
  Footprints,
  Clock,
  List,
  Search,
  MapPin
} from 'lucide-react-native';

import { useApp } from '../state/AppContext';
import { NoBusState } from './StateViews';
import { calculateFare } from '../data/fares';
import { fmtDuration, fmtWalkKm, walkDistanceKm, walkMinutes } from '../lib/routeDisplay';
import { colors } from '../theme';

const ACCENT = '#FF6B6B';
const DARK = '#0D0F12';

const isWalkOnly = (route) =>
  Boolean(
    route?.isWalkOnly || route?.id === 'walk_only' || (!route?.isTransfer && route?.name === 'Sadece Yürü')
  );

const fmtTL = (amount) => `${Number(amount).toFixed(2).replace('.', ',')} ₺`;

const FILTERS = [
  { key: 'onerilen', label: 'Önerilen' },
  { key: 'aktarmasiz', label: 'Aktarmasız' },
  { key: 'azyurume', label: 'Az yürüme' }
];

const decorate = (route, idx) => {
  const walkOnly = isWalkOnly(route);
  const transfer = Boolean(route.isTransfer);
  const legs = route.legs || [];
  const l1 = transfer
    ? route.line1 || legs[0]?.line || 'Hat'
    : route.name || route.lineCode || legs[0]?.line || 'Hat';
  const l2 = transfer ? route.line2 || legs[1]?.line || 'Hat' : null;
  const c1 = route.color || '#3B82F6';
  const c2 = route.color2 || '#F59E0B';
  const leg2Min = Number(legs[1]?.minutes) || 0;
  const transferWaitMin = transfer ? Math.round(Number(route.transferWaitMins) || 0) : 0;
  const leg1Min =
    Math.round(Number(legs[0]?.minutes) || 0) ||
    Math.max(0, Math.round(Number(route.busTimeMins) || 0) - transferWaitMin - leg2Min);
  const startWalkKm = walkDistanceKm(route, 'start');
  const endWalkKm = walkDistanceKm(route, 'end');
  const startWalkMin = walkMinutes(route, 'start');
  const endWalkMin = walkMinutes(route, 'end');
  const totalWalkMin = startWalkMin + endWalkMin;
  const transferWalkKm =
    Number(route.transferWalkDistance) > 0 ? Number(route.transferWalkDistance) : 0;

  return {
    route,
    idx,
    walkOnly,
    transfer,
    legs,
    l1,
    l2,
    c1,
    c2,
    leg1Min,
    leg2Min,
    transferWaitMin,
    startWalkKm,
    endWalkKm,
    startWalkMin,
    endWalkMin,
    totalWalkMin,
    transferWalkKm,
    fare: calculateFare('tam', transfer),
    studentFare: calculateFare('ogrenci', transfer)
  };
};

const orderByFilter = (items, key) => {
  if (key === 'aktarmasiz') {
    return items.filter((item) => !item.walkOnly && !item.transfer);
  }
  if (key === 'azyurume') {
    return [...items].sort(
      (a, b) => a.totalWalkMin - b.totalWalkMin || a.route.totalTime - b.route.totalTime
    );
  }
  return items;
};

export default function RouteSheet({ bottomInset = 0, onChangeOrigin, onChangeDestination }) {
  const router = useRouter();
  const {
    routes,
    noRoutes,
    loadingRoute,
    selectedIdx,
    setSelectedIdx,
    toLocation,
    saveDestination,
    savedPlaces
  } = useApp();
  const [filter, setFilter] = useState('onerilen');
  const [showAll, setShowAll] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);

  useEffect(() => {
    setFilter('onerilen');
    setShowAll(false);
    setStepsOpen(false);
  }, [routes]);

  const hasRoutes = Boolean(routes?.length);
  const isLoading = loadingRoute && !hasRoutes && !noRoutes;
  if (!hasRoutes && !noRoutes && !isLoading) return null;

  const openOrigin = () => onChangeOrigin?.();
  const openDestination = () => onChangeDestination?.();

  if (isLoading) {
    return (
      <View style={[styles.sheet, { paddingBottom: bottomInset + 12 }]}>
        <Grabber />
        <View style={styles.header}>
          <Text style={styles.title}>Rotalar</Text>
          <Text style={styles.count}>Aranıyor…</Text>
        </View>
        <View style={styles.filters}>
          {FILTERS.map((item) => (
            <View key={item.key} style={[styles.filterChip, styles.filterDisabled]}>
              <Text style={styles.filterText}>{item.label}</Text>
            </View>
          ))}
        </View>
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          <RouteSkeleton />
        </ScrollView>
      </View>
    );
  }

  if (!hasRoutes) {
    return (
      <View style={[styles.sheet, { paddingBottom: bottomInset + 12 }]}>
        <Grabber />
        <View style={styles.header}>
          <Text style={styles.title}>Rotalar</Text>
          <Text style={styles.count}>Sonuç yok</Text>
        </View>
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          <NoBusState
            title="Otobüs yok"
            description="Bu güzergâhta uygun bir otobüs seferi bulunamadı. Başlangıç veya varış noktasını değiştirip tekrar dene."
            primaryLabel="Başlangıcı Değiştir"
            primaryIcon={Search}
            onPrimary={openOrigin}
            secondaryLabel="Hedefi Değiştir"
            secondaryIcon={MapPin}
            onSecondary={openDestination}
          />
        </ScrollView>
      </View>
    );
  }

  const goWalk = (stop, { line = '', color = '#64748B', head = '', mode } = {}) => {
    if (!stop?.lat || !stop?.lon) return;
    router.push({
      pathname: '/walk',
      params: {
        lat: String(stop.lat),
        lon: String(stop.lon),
        name: stop.name || (mode === 'walk' ? 'Hedef' : 'Durak'),
        line: String(line),
        color: String(color),
        head: String(head),
        ...(mode ? { mode } : {})
      }
    });
  };

  const startWalk = (route) => {
    goWalk(route?.startStop, {
      line: route.legs?.[0]?.line || route.line1 || route.name || '',
      color: route.color || '#3B82F6',
      head: route.legs?.[0]?.headSign || route.description || ''
    });
  };

  const startWalkOnly = (route) => {
    const end = route?.endStop;
    goWalk({ ...end, name: toLocation?.name || end?.name || 'Hedef' }, { mode: 'walk' });
  };

  const all = routes.map(decorate);
  const fastestIdx = routes.reduce((best, route, idx) => {
    if (best == null || route.totalTime < routes[best].totalTime) return idx;
    return best;
  }, null);
  const fastestBus = all
    .filter((item) => !item.walkOnly)
    .reduce((min, item) => Math.min(min, Number(item.route.totalTime) || Infinity), Infinity);

  const filtered = orderByFilter(all, filter);
  const selectedItem = filtered.find((item) => item.idx === selectedIdx) || filtered[0] || null;
  const ordered = selectedItem
    ? [selectedItem, ...filtered.filter((item) => item.idx !== selectedItem.idx)]
    : [];
  const shown = showAll ? ordered : ordered.slice(0, 3);
  const hiddenCount = Math.max(0, ordered.length - 3);
  const isSaved = Boolean(
    toLocation?.lat &&
      savedPlaces.some(
        (p) =>
          p.name === toLocation.name ||
          (Math.abs(Number(p.lat) - toLocation.lat) < 1e-5 &&
            Math.abs(Number(p.lon) - toLocation.lon) < 1e-5)
      )
  );

  const applyFilter = (key) => {
    setFilter(key);
    setShowAll(false);
    setStepsOpen(false);
    const next = orderByFilter(all, key);
    if (next.length) setSelectedIdx(next[0].idx);
  };

  const selectRoute = (idx) => {
    setSelectedIdx(idx);
    setStepsOpen(false);
  };

  return (
    <View style={[styles.sheet, { paddingBottom: bottomInset + 12 }]}>
      <Grabber />
      <View style={styles.header}>
        <Text style={styles.title}>Rotalar</Text>
        <Text style={styles.count}>{filtered.length} seçenek</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={saveDestination} hitSlop={8} style={styles.headerIcon}>
          <Bookmark size={16} color={colors.text} fill={isSaved ? colors.text : 'none'} />
        </Pressable>
      </View>

      <View style={styles.filters}>
        {FILTERS.map((item) => {
          const active = filter === item.key;
          return (
            <Pressable
              key={item.key}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => applyFilter(item.key)}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      >
        {!ordered.length ? (
          <View style={styles.filterEmpty}>
            <Text style={styles.filterEmptyTitle}>Bu filtreye uygun rota yok</Text>
            <Pressable style={styles.filterReset} onPress={() => applyFilter('onerilen')}>
              <Text style={styles.filterResetText}>Tüm rotaları göster</Text>
            </Pressable>
          </View>
        ) : null}

        {shown.map((item) => {
          const {
            route,
            idx,
            walkOnly,
            transfer,
            l1,
            l2,
            leg1Min,
            leg2Min,
            transferWaitMin,
            startWalkKm,
            endWalkKm,
            startWalkMin,
            endWalkMin,
            totalWalkMin,
            transferWalkKm,
            fare,
            studentFare
          } = item;
          const selected = idx === selectedIdx;
          const isFastest = idx === fastestIdx;

          if (!selected) {
            return (
              <Pressable key={`route_${idx}`} style={styles.card} onPress={() => selectRoute(idx)}>
                <View style={styles.compactTop}>
                  {walkOnly ? (
                    <View style={styles.badgeSmall}>
                      <Footprints size={13} color={colors.text} />
                    </View>
                  ) : (
                    <View style={styles.badgeRow}>
                      <View style={styles.badgeSmall}>
                        <Text style={styles.badgeSmallText}>{l1}</Text>
                      </View>
                      {l2 ? (
                        <>
                          <Text style={styles.badgeArrowSmall}>›</Text>
                          <View style={styles.badgeSmall}>
                            <Text style={styles.badgeSmallText}>{l2}</Text>
                          </View>
                        </>
                      ) : null}
                    </View>
                  )}
                  <Text style={styles.compactDuration}>{fmtDuration(route.totalTime)}</Text>
                  <View style={{ flex: 1 }} />
                  <Text style={[styles.price, walkOnly && styles.freeText]}>
                    {walkOnly ? 'Ücretsiz' : fmtTL(fare)}
                  </Text>
                </View>
                <Text style={styles.compactMeta} numberOfLines={1}>
                  {walkOnly
                    ? `Yürüyerek · ${fmtDuration(route.totalTime)}`
                    : `${transfer ? '1 aktarma' : 'Aktarmasız'} · ${totalWalkMin} dk yürüme${
                        transfer ? ` · ${transferWaitMin} dk bekleme` : ''
                      }`}
                </Text>
              </Pressable>
            );
          }

          const walkFaster =
            walkOnly && Number.isFinite(fastestBus)
              ? Math.round(fastestBus - Number(route.totalTime || 0))
              : 0;

          return (
            <Pressable key={`route_${idx}`} style={[styles.card, styles.cardSelected]}>
              <View style={styles.selectedTop}>
                {walkOnly ? (
                  <View style={styles.badgeBig}>
                    <Footprints size={15} color={DARK} />
                  </View>
                ) : (
                  <View style={styles.badgeRow}>
                    <View style={styles.badgeBig}>
                      <Text style={styles.badgeBigText}>{l1}</Text>
                    </View>
                    {l2 ? (
                      <>
                        <Text style={styles.badgeArrow}>›</Text>
                        <View style={styles.badgeBig}>
                          <Text style={styles.badgeBigText}>{l2}</Text>
                        </View>
                      </>
                    ) : null}
                  </View>
                )}
                <Text style={styles.selectedDuration}>{fmtDuration(route.totalTime)}</Text>
                {isFastest ? <Text style={styles.fastest}>En hızlı</Text> : null}
                <View style={{ flex: 1 }} />
                <Text style={[styles.price, styles.selectedPrice, walkOnly && styles.freeText]}>
                  {walkOnly ? 'Ücretsiz' : fmtTL(fare)}
                </Text>
              </View>

              {walkOnly ? (
                <View style={styles.walkStrip}>
                  <Footprints size={14} color={colors.text} />
                  <Text style={styles.walkStripText}>Yürüyerek · {fmtDuration(route.totalTime)}</Text>
                </View>
              ) : (
                <View style={styles.stripRow}>
                  {startWalkMin > 0 ? (
                    <View style={styles.stripSide}>
                      <Footprints size={13} color={colors.muted} />
                      <Text style={styles.stripSideText}>{startWalkMin}</Text>
                    </View>
                  ) : null}
                  <View style={styles.stripBar}>
                    <Text style={styles.stripBarText} numberOfLines={1}>
                      {l1} · {leg1Min} dk
                    </Text>
                  </View>
                  {transfer ? (
                    <>
                      <View style={styles.stripSide}>
                        <Clock size={13} color={colors.muted} />
                        <Text style={styles.stripSideText}>{transferWaitMin}</Text>
                      </View>
                      <View style={styles.stripBar}>
                        <Text style={styles.stripBarText} numberOfLines={1}>
                          {l2} · {leg2Min} dk
                        </Text>
                      </View>
                    </>
                  ) : null}
                  {endWalkMin > 0 ? (
                    <View style={styles.stripSide}>
                      <Footprints size={13} color={colors.muted} />
                      <Text style={styles.stripSideText}>{endWalkMin}</Text>
                    </View>
                  ) : null}
                </View>
              )}

              <Text style={styles.selectedSub} numberOfLines={1}>
                {walkOnly
                  ? walkFaster > 0
                    ? `Otobüsten ${walkFaster} dk daha hızlı`
                    : 'Otobüs beklemeden doğrudan yürüyüş'
                  : transfer
                    ? `Aktarma: ${route.transferStop?.name || 'Aktarma durağı'} · ${transferWaitMin} dk bekleme`
                    : `${route.startStop?.name || 'Biniş'} → ${route.endStop?.name || 'İniş'}`}
              </Text>

              <View style={styles.actions}>
                {walkOnly ? (
                  <Pressable style={styles.goBtn} onPress={() => startWalkOnly(route)}>
                    <Navigation size={15} color={colors.bg} />
                    <Text style={styles.goBtnText}>Yürümeye Başla</Text>
                  </Pressable>
                ) : (
                  <>
                    <Pressable style={styles.goBtn} onPress={() => startWalk(route)}>
                      <Navigation size={15} color={colors.bg} />
                      <Text style={styles.goBtnText}>Durağa Git</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.stepsCircle, stepsOpen && styles.stepsCircleActive]}
                      onPress={() => setStepsOpen((v) => !v)}
                      accessibilityRole="button"
                      accessibilityLabel="Adımlar"
                    >
                      <List size={17} color={stepsOpen ? colors.bg : colors.text} />
                    </Pressable>
                  </>
                )}
              </View>

              {stepsOpen && !walkOnly ? (
                <View style={styles.stepsBox}>
                  {startWalkKm > 0 && (
                    <StepRow
                      icon={Footprints}
                      text={`${route.startStop?.name || 'Durak'} durağına yürü (${startWalkMin} dk · ${fmtWalkKm(startWalkKm)})`}
                    />
                  )}
                  <StepRow
                    icon={Bus}
                    text={`${l1} hattına bin${
                      route.legs?.[0]?.headSign ? ` (${route.legs[0].headSign})` : ''
                    }${
                      route.legs?.[0]?.stopCount || route.legs?.[0]?.stops?.length
                        ? ` · ${route.legs[0].stopCount || route.legs[0].stops.length} durak`
                        : ''
                    }`}
                  />
                  {transfer && (
                    <>
                      <StepRow
                        icon={Bus}
                        text={`${route.transferStop?.name || 'Aktarma durağı'} durağında in${
                          transferWalkKm > 0 ? `, ${fmtWalkKm(transferWalkKm)} yürü` : ''
                        }, ${l2} hattına aktarma yap`}
                      />
                      <StepRow
                        icon={Bus}
                        text={`${l2} hattına bin${
                          route.legs?.[1]?.headSign ? ` (${route.legs[1].headSign})` : ''
                        }${
                          route.legs?.[1]?.stopCount || route.legs?.[1]?.stops?.length
                            ? ` · ${route.legs[1].stopCount || route.legs[1].stops.length} durak`
                            : ''
                        }`}
                      />
                    </>
                  )}
                  <StepRow
                    icon={Bus}
                    text={`${route.endStop?.name || 'İniş durağı'} durağında in`}
                  />
                  {endWalkKm > 0 && (
                    <StepRow
                      icon={Footprints}
                      text={`Hedefe yürü (${endWalkMin} dk · ${fmtWalkKm(endWalkKm)})`}
                    />
                  )}
                  <Text style={styles.stepArrive}>Varış: {toLocation?.name || 'Hedef'}</Text>
                  <Text style={styles.fareNote}>
                    Ücret: Tam {fmtTL(fare)} · Öğrenci {fmtTL(studentFare)}
                    {transfer ? ' (aktarmalı)' : ''}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}

      </ScrollView>

      {ordered.length > 3 ? (
        <Pressable style={styles.moreBtn} onPress={() => setShowAll((v) => !v)}>
          <Text style={styles.moreText}>
            {showAll ? 'Daha az göster' : `${hiddenCount} rota daha göster`}
          </Text>
          {showAll ? (
            <ChevronUp size={15} color={colors.muted} />
          ) : (
            <ChevronDown size={15} color={colors.muted} />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

function Grabber() {
  return (
    <View style={styles.grabberBox}>
      <View style={styles.grabber} />
    </View>
  );
}

function StepRow({ icon: Icon, text }) {
  return (
    <View style={styles.stepRow}>
      <Icon size={13} color={colors.muted} style={{ marginTop: 2 }} />
      <Text style={styles.stepLine}>{text}</Text>
    </View>
  );
}

function RouteSkeleton() {
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.45, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View style={{ opacity: pulse, gap: 10 }}>
      <View style={styles.skBigCard}>
        <View style={styles.skRowTop}>
          <View style={[styles.skBox, { width: 38, height: 28 }]} />
          <View style={[styles.skBox, { width: 66, height: 24 }]} />
          <View style={{ flex: 1 }} />
          <View style={[styles.skBox, { width: 52, height: 18 }]} />
        </View>
        <View style={[styles.skBox, { height: 30, borderRadius: 10 }]} />
        <View style={[styles.skBox, { height: 11, width: '68%' }]} />
        <View style={[styles.skBox, { height: 40, borderRadius: 999 }]} />
      </View>
      {[0, 1].map((i) => (
        <View key={`sk_route_${i}`} style={styles.skCompact}>
          <View style={styles.skRowTop}>
            <View style={[styles.skBox, { width: 30, height: 24 }]} />
            <View style={[styles.skBox, { width: 54, height: 20 }]} />
            <View style={{ flex: 1 }} />
            <View style={[styles.skBox, { width: 46, height: 16 }]} />
          </View>
          <View style={[styles.skBox, { height: 10, width: '56%' }]} />
        </View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '64%',
    backgroundColor: '#101217',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingTop: 7,
    paddingHorizontal: 16
  },
  grabberBox: { alignItems: 'center', paddingBottom: 7 },
  grabber: { width: 34, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  count: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '700',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
    overflow: 'hidden'
  },
  headerIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)'
  },
  filters: { flexDirection: 'row', gap: 7, marginBottom: 11 },
  filterChip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  filterChipActive: { backgroundColor: colors.text, borderColor: colors.text },
  filterDisabled: { opacity: 0.45 },
  filterText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  filterTextActive: { color: colors.bg },
  list: { flexShrink: 1 },
  listContent: { paddingBottom: 4 },
  card: {
    paddingVertical: 9,
    paddingHorizontal: 2,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.07)'
  },
  cardSelected: {
    backgroundColor: '#15181F',
    borderWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 20,
    paddingVertical: 11,
    paddingHorizontal: 12,
    marginVertical: 2
  },
  compactTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  compactDuration: { color: colors.text, fontSize: 16, fontWeight: '800' },
  compactMeta: { color: colors.muted, fontSize: 11, marginTop: 4 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  badgeSmall: {
    minWidth: 30,
    height: 24,
    paddingHorizontal: 6,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeSmallText: { color: colors.text, fontSize: 11, fontWeight: '800' },
  badgeArrowSmall: { color: colors.dim, fontSize: 13, fontWeight: '700' },
  badgeBig: {
    minWidth: 38,
    height: 28,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeBigText: { color: DARK, fontSize: 13.5, fontWeight: '800' },
  badgeArrow: { color: colors.dim, fontSize: 15, fontWeight: '700' },
  selectedTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  selectedDuration: { color: colors.text, fontSize: 20, fontWeight: '800' },
  fastest: { color: ACCENT, fontSize: 10.5, fontWeight: '700' },
  price: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
  selectedPrice: { fontSize: 13.5 },
  freeText: { color: colors.muted, fontWeight: '600' },
  stripRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 9 },
  stripSide: { flexDirection: 'row', alignItems: 'center', gap: 3, minWidth: 22, justifyContent: 'center' },
  stripSideText: { color: colors.muted, fontSize: 11.5, fontWeight: '700' },
  stripBar: {
    flex: 1,
    height: 30,
    borderRadius: 10,
    backgroundColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6
  },
  stripBarText: { color: DARK, fontSize: 12, fontWeight: '800' },
  walkStrip: {
    marginTop: 10,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  walkStripText: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
  selectedSub: { color: colors.muted, fontSize: 11.5, marginTop: 7 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 },
  goBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 40,
    borderRadius: 999,
    backgroundColor: colors.text
  },
  goBtnText: { color: colors.bg, fontSize: 13, fontWeight: '800' },
  stepsCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  stepsCircleActive: { backgroundColor: colors.text, borderColor: colors.text },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10
  },
  moreText: { color: colors.muted, fontSize: 11.5, fontWeight: '700' },
  filterEmpty: { alignItems: 'center', paddingVertical: 20, gap: 10 },
  filterEmptyTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  filterReset: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.text
  },
  filterResetText: { color: colors.bg, fontSize: 11.5, fontWeight: '800' },
  stepsBox: {
    gap: 5,
    padding: 9,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.04)',
    marginTop: 9
  },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  stepLine: { flex: 1, color: colors.muted, fontSize: 11, lineHeight: 16 },
  stepArrive: { color: colors.text, fontSize: 11, fontWeight: '600', marginTop: 2 },
  fareNote: { color: colors.dim, fontSize: 10, fontWeight: '600' },
  skBigCard: {
    padding: 12,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.028)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 10
  },
  skCompact: { paddingVertical: 10, paddingHorizontal: 2, gap: 8 },
  skRowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  skBox: { borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.09)' }
});
