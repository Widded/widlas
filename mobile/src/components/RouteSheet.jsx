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
  ChevronRight,
  Bus,
  Footprints,
  List,
  Search,
  MapPin
} from 'lucide-react-native';

import { useApp } from '../state/AppContext';
import { NoBusState } from './StateViews';
import { calculateFare } from '../data/fares';
import {
  destOf,
  fmtDuration,
  fmtWalkKm,
  walkDistanceKm,
  walkMinutes
} from '../lib/routeDisplay';
import { getLineInk } from '../lib/lineColors';

const BG = '#0F1413';
const CARD = '#1B2120';
const INNER = '#222726';
const TEXT = '#E6ECE9';
const SUB = '#BCC9C6';
const MUTED = '#8C9D9D';
const DIM = '#6B7A77';
const MINT = '#5EEAD4';
const MINT_INK = '#0B100F';
const GREEN = '#4ADE80';
const DIVIDER = 'rgba(255,255,255,0.055)';

const isWalkOnly = (route) =>
  Boolean(
    route?.isWalkOnly || route?.id === 'walk_only' || (!route?.isTransfer && route?.name === 'Sadece Yürü')
  );

const fmtTL = (amount) => `${Number(amount).toFixed(2).replace('.', ',')} ₺`;

const fmtClock = (date) =>
  date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

const addMinutes = (date, minutes) =>
  new Date(date.getTime() + Math.max(0, Number(minutes) || 0) * 60000);

const FILTERS = [
  { key: 'onerilen', label: 'Önerilen' },
  { key: 'aktarmasiz', label: 'Aktarmasız' },
  { key: 'azyurume', label: 'Az yürüme' }
];

const decorate = (route, idx, now) => {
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

  const depDate = addMinutes(now, startWalkMin);
  const arrDate = addMinutes(now, Number(route.totalTime) || 0);
  const startTime = fmtClock(now);
  const depTime = fmtClock(depDate);
  const arrTime = fmtClock(arrDate);

  const startName = route.startStop?.name || 'Biniş';
  const firstTitle = /Durağı$/i.test(startName) ? startName : `${startName} Durağı`;
  const firstSubParts = [];
  if (startWalkMin > 0) firstSubParts.push(`${startWalkMin} dk yürüme`);
  firstSubParts.push(`${depTime} kalkış`);
  if (!transfer) {
    const dirDest = destOf(legs[0]?.headSign);
    if (dirDest) firstSubParts.push(`${dirDest} yönü`);
  }
  const firstSub = firstSubParts.join(' · ');
  const secondTitle = transfer
    ? `${destOf(legs[1]?.headSign) || route.endStop?.name || 'Varış'} Yönü`
    : null;
  const secondSub = transfer ? `${transferWaitMin} dk aktarma bekleme` : null;
  const meta = walkOnly
    ? `Yürüyerek · ${fmtDuration(route.totalTime)}`
    : transfer
      ? `${route.transferStop?.name || 'Aktarma'} · ${totalWalkMin} dk yürüme · ${transferWaitMin} dk bekleme`
      : `${startName} · ${totalWalkMin > 0 ? `${totalWalkMin} dk yürüme` : 'Aktarmasız'}`;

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
    startTime,
    depTime,
    arrTime,
    firstTitle,
    firstSub,
    secondTitle,
    secondSub,
    meta,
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
  const [now] = useState(() => new Date());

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

  const all = routes.map((route, idx) => decorate(route, idx, now));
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
  const others = ordered.slice(1);
  const visibleOthers = showAll ? others : others.slice(0, 2);
  const hiddenCount = Math.max(0, others.length - 2);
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

  const renderSelected = (item) => {
    const {
      route,
      idx,
      walkOnly,
      transfer,
      l1,
      l2,
      c1,
      c2,
      leg1Min,
      leg2Min,
      startWalkKm,
      endWalkKm,
      startWalkMin,
      endWalkMin,
      transferWalkKm,
      startTime,
      arrTime,
      firstTitle,
      firstSub,
      secondTitle,
      secondSub,
      fare,
      studentFare
    } = item;
    const isFastest = idx === fastestIdx;
    const walkFaster =
      walkOnly && Number.isFinite(fastestBus)
        ? Math.round(fastestBus - Number(route.totalTime || 0))
        : 0;

    return (
      <Pressable key={`route_${idx}`} style={styles.cardSelected}>
        <View style={styles.selectedTop}>
          <View style={styles.selectedHeadLeft}>
            <Text style={styles.selectedDuration}>{fmtDuration(route.totalTime)}</Text>
            {isFastest ? (
              <View style={styles.fastestPill}>
                <Text style={styles.fastestText}>En hızlı</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.selectedHeadRight}>
            <Text style={styles.timeRange}>
              {startTime} - {arrTime}
            </Text>
            <Text style={styles.price}>{walkOnly ? 'Ücretsiz' : fmtTL(fare)}</Text>
          </View>
        </View>

        <View style={styles.legBox}>
          {walkOnly ? (
            <View style={styles.legRow}>
              <View style={[styles.badgeBig, { backgroundColor: INNER }]}>
                <Footprints size={15} color={TEXT} />
              </View>
              <View style={styles.legMain}>
                <Text style={styles.legTitle}>Yürüyerek</Text>
                <Text style={styles.legSub} numberOfLines={1}>
                  {walkFaster > 0
                    ? `Otobüsten ${walkFaster} dk daha hızlı`
                    : 'Otobüs beklemeden doğrudan yürüyüş'}
                </Text>
              </View>
              <Text style={styles.legMin}>{fmtDuration(route.totalTime)}</Text>
            </View>
          ) : (
            <>
              <View style={styles.legRow}>
                <View style={[styles.badgeBig, { backgroundColor: c1 }]}>
                  <Text style={[styles.badgeBigText, { color: getLineInk(c1) }]}>{l1}</Text>
                </View>
                <View style={styles.legMain}>
                  <Text style={styles.legTitle} numberOfLines={1}>
                    {firstTitle}
                  </Text>
                  <Text style={styles.legSub} numberOfLines={1}>
                    {firstSub}
                  </Text>
                </View>
                <Text style={styles.legMin}>{leg1Min} dk</Text>
              </View>
              {transfer ? (
                <View style={[styles.legRow, styles.legRowDivider]}>
                  <View style={[styles.badgeBig, { backgroundColor: c2 }]}>
                    <Text style={[styles.badgeBigText, { color: getLineInk(c2) }]}>{l2}</Text>
                  </View>
                  <View style={styles.legMain}>
                    <Text style={styles.legTitle} numberOfLines={1}>
                      {secondTitle}
                    </Text>
                    <Text style={styles.legSub} numberOfLines={1}>
                      {secondSub}
                    </Text>
                  </View>
                  <Text style={styles.legMin}>{leg2Min} dk</Text>
                </View>
              ) : null}
            </>
          )}
        </View>

        <View style={styles.actions}>
          {walkOnly ? (
            <Pressable style={styles.goBtn} onPress={() => startWalkOnly(route)}>
              <Navigation size={16} color={MINT_INK} />
              <Text style={styles.goBtnText}>Yürümeye Başla</Text>
            </Pressable>
          ) : (
            <>
              <Pressable style={styles.goBtn} onPress={() => startWalk(route)}>
                <Navigation size={16} color={MINT_INK} />
                <Text style={styles.goBtnText}>Durağa Git</Text>
              </Pressable>
              <Pressable
                style={[styles.stepsCircle, stepsOpen && styles.stepsCircleActive]}
                onPress={() => setStepsOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel="Adımlar"
              >
                <List size={18} color={stepsOpen ? MINT_INK : TEXT} />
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
  };

  return (
    <View style={[styles.sheet, { paddingBottom: bottomInset + 12 }]}>
      <Grabber />
      <View style={styles.header}>
        <Text style={styles.title}>Rotalar</Text>
        <Text style={styles.count}>{filtered.length} seçenek</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={saveDestination} hitSlop={8} style={styles.headerIcon}>
          <Bookmark size={17} color={TEXT} fill={isSaved ? TEXT : 'none'} />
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

        {selectedItem ? renderSelected(selectedItem) : null}

        {visibleOthers.length > 0 ? (
          <>
            <Text style={styles.sectionLabel}>DİĞER SEÇENEKLER</Text>
            <View style={styles.otherCard}>
              {visibleOthers.map((item, i) => {
                const { route, idx, walkOnly, l1, l2, c1, c2, fare, meta } = item;
                return (
                  <Pressable
                    key={`route_${idx}`}
                    style={[styles.compactRow, i > 0 && styles.compactRowDivider]}
                    onPress={() => selectRoute(idx)}
                  >
                    <View style={styles.compactTop}>
                      {walkOnly ? (
                        <View style={[styles.badgeSmall, { backgroundColor: INNER }]}>
                          <Footprints size={13} color={TEXT} />
                        </View>
                      ) : (
                        <View style={styles.badgeRow}>
                          <View style={[styles.badgeSmall, { backgroundColor: c1 }]}>
                            <Text style={[styles.badgeSmallText, { color: getLineInk(c1) }]}>
                              {l1}
                            </Text>
                          </View>
                          {l2 ? (
                            <>
                              <Text style={styles.badgeArrowSmall}>›</Text>
                              <View style={[styles.badgeSmall, { backgroundColor: c2 }]}>
                                <Text style={[styles.badgeSmallText, { color: getLineInk(c2) }]}>
                                  {l2}
                                </Text>
                              </View>
                            </>
                          ) : null}
                        </View>
                      )}
                      <Text style={styles.compactDuration}>{fmtDuration(route.totalTime)}</Text>
                      <View style={{ flex: 1 }} />
                      <Text style={styles.compactPrice}>
                        {walkOnly ? 'Ücretsiz' : fmtTL(fare)}
                      </Text>
                      <ChevronRight size={15} color={MUTED} />
                    </View>
                    <Text style={styles.compactMeta} numberOfLines={1}>
                      {meta}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}
      </ScrollView>

      {others.length > 2 ? (
        <Pressable style={styles.moreBtn} onPress={() => setShowAll((v) => !v)}>
          <Text style={styles.moreText}>
            {showAll ? 'Daha az göster' : `${hiddenCount} rota daha göster`}
          </Text>
          {showAll ? (
            <ChevronUp size={15} color={MINT} />
          ) : (
            <ChevronDown size={15} color={MINT} />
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
      <Icon size={13} color={MUTED} style={{ marginTop: 2 }} />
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
          <View style={[styles.skBox, { width: 72, height: 28 }]} />
          <View style={{ flex: 1 }} />
          <View style={[styles.skBox, { width: 64, height: 14 }]} />
        </View>
        <View style={[styles.skBox, { height: 76, borderRadius: 14 }]} />
        <View style={[styles.skBox, { height: 46, borderRadius: 999 }]} />
      </View>
      {[0, 1].map((i) => (
        <View key={`sk_route_${i}`} style={styles.skCompact}>
          <View style={styles.skRowTop}>
            <View style={[styles.skBox, { width: 34, height: 24 }]} />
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
    maxHeight: '65%',
    backgroundColor: BG,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: 8,
    paddingHorizontal: 16
  },
  grabberBox: { alignItems: 'center', paddingBottom: 10 },
  grabber: { width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.16)' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  title: { color: TEXT, fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  count: { color: MUTED, fontSize: 12.5, fontWeight: '600', marginTop: 8 },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.055)'
  },
  filters: { flexDirection: 'row', gap: 7, marginBottom: 12 },
  filterChip: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.045)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  filterChipActive: { backgroundColor: '#253230' },
  filterDisabled: { opacity: 0.45 },
  filterText: { color: '#D8DFDC', fontSize: 12.5, fontWeight: '700' },
  filterTextActive: { color: MINT },
  list: { flexShrink: 1 },
  listContent: { paddingBottom: 4 },
  cardSelected: {
    backgroundColor: CARD,
    borderRadius: 20,
    padding: 14,
    marginBottom: 2
  },
  selectedTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8
  },
  selectedHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  selectedDuration: { color: TEXT, fontSize: 30, fontWeight: '800', letterSpacing: -0.6 },
  fastestPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(74,222,128,0.14)'
  },
  fastestText: { color: GREEN, fontSize: 10.5, fontWeight: '700' },
  selectedHeadRight: { alignItems: 'flex-end', gap: 3, paddingTop: 2 },
  timeRange: { color: SUB, fontSize: 12.5, fontWeight: '600' },
  price: { color: SUB, fontSize: 12.5, fontWeight: '600' },
  legBox: {
    marginTop: 12,
    borderRadius: 14,
    backgroundColor: INNER,
    paddingHorizontal: 12
  },
  legRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  legRowDivider: { borderTopWidth: 1, borderTopColor: DIVIDER },
  badgeBig: {
    minWidth: 40,
    height: 28,
    paddingHorizontal: 8,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeBigText: { fontSize: 12.5, fontWeight: '800' },
  legMain: { flex: 1, minWidth: 0 },
  legTitle: { color: TEXT, fontSize: 14.5, fontWeight: '700', lineHeight: 18 },
  legSub: { color: MUTED, fontSize: 12, fontWeight: '500', marginTop: 2 },
  legMin: { color: SUB, fontSize: 13, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  goBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 46,
    borderRadius: 999,
    backgroundColor: MINT
  },
  goBtnText: { color: MINT_INK, fontSize: 14, fontWeight: '800' },
  stepsCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: INNER,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  stepsCircleActive: { backgroundColor: MINT, borderColor: MINT },
  sectionLabel: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginTop: 16,
    marginBottom: 8,
    marginLeft: 2
  },
  otherCard: {
    backgroundColor: CARD,
    borderRadius: 18,
    paddingHorizontal: 14,
    overflow: 'hidden'
  },
  compactRow: { paddingVertical: 13 },
  compactRowDivider: { borderTopWidth: 1, borderTopColor: DIVIDER },
  compactTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  compactDuration: { color: TEXT, fontSize: 16.5, fontWeight: '800' },
  compactPrice: { color: MUTED, fontSize: 12, fontWeight: '600' },
  compactMeta: { color: SUB, fontSize: 12.5, fontWeight: '500', marginTop: 6 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  badgeSmall: {
    minWidth: 34,
    height: 24,
    paddingHorizontal: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeSmallText: { fontSize: 11.5, fontWeight: '800' },
  badgeArrowSmall: { color: DIM, fontSize: 13, fontWeight: '700' },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 12
  },
  moreText: { color: MINT, fontSize: 12.5, fontWeight: '700' },
  filterEmpty: { alignItems: 'center', paddingVertical: 20, gap: 10 },
  filterEmptyTitle: { color: TEXT, fontSize: 13, fontWeight: '700' },
  filterReset: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: MINT
  },
  filterResetText: { color: MINT_INK, fontSize: 11.5, fontWeight: '800' },
  stepsBox: {
    gap: 5,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.04)',
    marginTop: 10
  },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  stepLine: { flex: 1, color: MUTED, fontSize: 11.5, lineHeight: 16 },
  stepArrive: { color: TEXT, fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  fareNote: { color: DIM, fontSize: 10.5, fontWeight: '600' },
  skBigCard: {
    padding: 14,
    borderRadius: 20,
    backgroundColor: CARD,
    gap: 10
  },
  skCompact: { paddingVertical: 10, paddingHorizontal: 2, gap: 8 },
  skRowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  skBox: { borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.08)' }
});
