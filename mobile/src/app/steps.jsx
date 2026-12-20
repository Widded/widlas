import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Flag,
  Footprints,
  Map as MapIcon,
  Navigation
} from 'lucide-react-native';

import { useApp } from '../state/AppContext';
import { calculateFare } from '../data/fares';
import {
  addMinutes,
  destOf,
  fmtClock,
  fmtDuration,
  fmtTL,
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
const MINT = '#5EEAD4';
const MINT_INK = '#0B100F';
const DEST = '#F43F5E';
const DIVIDER = 'rgba(255,255,255,0.055)';

const isWalkOnly = (route) =>
  Boolean(
    route?.isWalkOnly || route?.id === 'walk_only' || (!route?.isTransfer && route?.name === 'Sadece Yürü')
  );

const legStopList = (leg) => {
  if (!leg) return [];
  const list = [leg.fromStop, ...(leg.stops || []), leg.toStop].filter(Boolean);
  const out = [];
  list.forEach((stop) => {
    if (!out.length || out[out.length - 1].name !== stop.name) out.push(stop);
  });
  return out;
};

export default function RouteStepsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { routes, selectedIdx, fromLocation, toLocation } = useApp();
  const [now] = useState(() => new Date());
  const [openLegs, setOpenLegs] = useState({});
  const route = routes?.[selectedIdx] || null;

  const data = useMemo(() => {
    if (!route) return null;
    const walkOnly = isWalkOnly(route);
    const transfer = Boolean(route.isTransfer);
    const legs = route.legs || [];
    const startWalkMin = walkMinutes(route, 'start');
    const endWalkMin = walkMinutes(route, 'end');
    const startWalkKm = walkDistanceKm(route, 'start');
    const endWalkKm = walkDistanceKm(route, 'end');
    const transferWaitMin = transfer ? Math.round(Number(route.transferWaitMins) || 0) : 0;
    const leg2Min = Math.round(Number(legs[1]?.minutes) || 0);
    const leg1Min =
      Math.round(Number(legs[0]?.minutes) || 0) ||
      Math.max(0, Math.round(Number(route.busTimeMins) || 0) - transferWaitMin - leg2Min);
    const transferWalkKm =
      Number(route.transferWalkDistance) > 0 ? Number(route.transferWalkDistance) : 0;
    const fare = calculateFare('tam', transfer);

    const tStart = now;
    const tWalkEnd = addMinutes(now, startWalkMin);
    const tLeg1End = addMinutes(tWalkEnd, leg1Min);
    const tTransferEnd = addMinutes(tLeg1End, transferWaitMin);
    const tLeg2End = addMinutes(tTransferEnd, leg2Min);
    const tArrive = addMinutes(now, Number(route.totalTime) || 0);

    return {
      walkOnly,
      transfer,
      legs,
      leg1Min,
      leg2Min,
      transferWaitMin,
      transferWalkKm,
      startWalkMin,
      endWalkMin,
      startWalkKm,
      endWalkKm,
      fare,
      tStart,
      tWalkEnd,
      tLeg1End,
      tTransferEnd,
      tLeg2End,
      tArrive
    };
  }, [now, route]);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!route || !data) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 4 }]}>
        <Text style={styles.breadcrumb}>Nerede? Rota Adımları</Text>
        <View style={styles.topbar}>
          <Pressable style={styles.backBtn} onPress={goBack} accessibilityRole="button" accessibilityLabel="Geri">
            <ChevronLeft size={20} color={TEXT} />
          </Pressable>
        </View>
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>Rota bilgisi bulunamadı.</Text>
          <Pressable style={styles.primaryBtn} onPress={goBack}>
            <Text style={styles.primaryBtnText}>Haritaya Dön</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const {
    walkOnly,
    transfer,
    legs,
    leg1Min,
    leg2Min,
    transferWaitMin,
    transferWalkKm,
    startWalkMin,
    endWalkMin,
    startWalkKm,
    endWalkKm,
    fare,
    tStart,
    tWalkEnd,
    tLeg1End,
    tTransferEnd,
    tLeg2End,
    tArrive
  } = data;

  const leg1 = legs[0] || null;
  const leg2 = legs[1] || null;
  const l1 = transfer ? route.line1 || leg1?.line || 'Hat' : route.name || leg1?.line || 'Hat';
  const l2 = transfer ? route.line2 || leg2?.line || 'Hat' : null;
  const c1 = route.color || '#3B82F6';
  const c2 = route.color2 || '#F59E0B';
  const startName = route.startStop?.name || 'Durak';
  const startTitle = /Durağı$/i.test(startName)
    ? `${startName}na yürü`
    : `${startName} Durağına yürü`;
  const endName = toLocation?.name || route.endStop?.name || 'Varış';
  const fromName = fromLocation?.name || route.startStop?.name || 'Başlangıç';

  const toggleLeg = (key) => setOpenLegs((prev) => ({ ...prev, [key]: !prev[key] }));

  const goWalk = (stop, { line = '', color = '#64748B', head = '', stopId = '', mode } = {}) => {
    if (!stop?.lat || !stop?.lon) return;
    router.replace({
      pathname: '/walk',
      params: {
        lat: String(stop.lat),
        lon: String(stop.lon),
        name: stop.name || (mode === 'walk' ? 'Hedef' : 'Durak'),
        line: String(line),
        color: String(color),
        head: String(head),
        ...(stopId ? { stopId: String(stopId) } : {}),
        ...(mode ? { mode } : {})
      }
    });
  };

  const startNavigation = () => {
    if (walkOnly) {
      const end = route.endStop;
      goWalk(
        { ...end, name: toLocation?.name || end?.name || 'Hedef' },
        { mode: 'walk' }
      );
      return;
    }
    goWalk(route.startStop, {
      line: leg1?.line || route.line1 || route.name || '',
      color: route.color || '#3B82F6',
      head: leg1?.headSign || route.description || '',
      stopId: route.startStop?.id || ''
    });
  };

  const renderBusLeg = (leg, lineCode, lineColor, minutes, departTime, key) => {
    if (!leg) return null;
    const stops = legStopList(leg);
    const stopCount = leg.stopCount || leg.stops?.length || Math.max(0, stops.length - 2);
    const open = Boolean(openLegs[key]);
    const dest = destOf(leg.headSign) || route.endStop?.name || 'Hat';
    return (
      <View style={[styles.row, styles.rowDivider]}>
        <View style={[styles.lineBadge, { backgroundColor: lineColor }]}>
          <Text style={[styles.lineBadgeText, { color: getLineInk(lineColor) }]}>{lineCode}</Text>
        </View>
        <View style={styles.rowMain}>
          <View style={styles.rowTop}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {dest} Yönü
            </Text>
            <Text style={styles.rowTime}>{fmtClock(departTime)}</Text>
          </View>
          <Text style={styles.rowSub}>
            {minutes} dk{stopCount ? ` · ${stopCount} durak` : ''}
          </Text>
          {stops.length > 0 ? (
            <>
              <Pressable
                style={styles.stopsToggle}
                onPress={() => toggleLeg(key)}
                accessibilityRole="button"
                accessibilityLabel={open ? 'Durakları gizle' : 'Durakları göster'}
              >
                <Text style={styles.stopsToggleText}>
                  {open ? 'Durakları gizle' : 'Durakları göster'}
                </Text>
                {open ? (
                  <ChevronUp size={14} color={MINT} />
                ) : (
                  <ChevronDown size={14} color={MINT} />
                )}
              </Pressable>
              {open ? (
                <View style={styles.stopsList}>
                  {stops.map((stop, i) => (
                    <View key={`${key}_stop_${stop.id || i}`} style={styles.stopRow}>
                      <View style={[styles.stopDot, { backgroundColor: lineColor }]} />
                      <Text style={styles.stopName} numberOfLines={1}>
                        {stop.name}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 4 }]}>
      <Text style={styles.breadcrumb}>Nerede? Rota Adımları</Text>
      <View style={styles.topbar}>
        <Pressable style={styles.backBtn} onPress={goBack} accessibilityRole="button" accessibilityLabel="Geri">
          <ChevronLeft size={20} color={TEXT} />
        </Pressable>
        <Pressable style={styles.mapBtn} onPress={goBack} accessibilityRole="button" accessibilityLabel="Haritaya dön">
          <MapIcon size={16} color={MINT} />
          <Text style={styles.mapBtnText}>Harita</Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>ROTA ADIMLARI</Text>
        <Text style={styles.title} numberOfLines={2}>
          {fromName} → {endName}
        </Text>
        <Text style={styles.subtitle}>
          {fmtDuration(route.totalTime)} · {fmtClock(tStart)} – {fmtClock(tArrive)} · {fmtTL(fare)}
        </Text>

        <View style={styles.card}>
          {walkOnly ? (
            <View style={styles.row}>
              <View style={styles.iconCircle}>
                <Footprints size={17} color={SUB} />
              </View>
              <View style={styles.rowMain}>
                <View style={styles.rowTop}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {endName} hedefine yürü
                  </Text>
                  <Text style={styles.rowTime}>{fmtClock(tStart)}</Text>
                </View>
                <Text style={styles.rowSub}>
                  {fmtDuration(route.totalTime)}
                  {startWalkKm > 0 ? ` · ${fmtWalkKm(startWalkKm)}` : ''}
                </Text>
              </View>
            </View>
          ) : (
            <>
              {(startWalkMin > 0 || startWalkKm > 0) && (
                <View style={styles.row}>
                  <View style={styles.iconCircle}>
                    <Footprints size={17} color={SUB} />
                  </View>
                  <View style={styles.rowMain}>
                    <View style={styles.rowTop}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {startTitle}
                      </Text>
                      <Text style={styles.rowTime}>{fmtClock(tStart)}</Text>
                    </View>
                    <Text style={styles.rowSub}>
                      {startWalkMin} dk
                      {startWalkKm > 0 ? ` · ${fmtWalkKm(startWalkKm)}` : ''}
                    </Text>
                  </View>
                </View>
              )}

              {renderBusLeg(leg1, l1, c1, leg1Min, tWalkEnd, 'leg1')}

              {transfer && (
                <View style={[styles.row, styles.rowDivider]}>
                  <View style={styles.iconCircle}>
                    <Clock size={17} color={SUB} />
                  </View>
                  <View style={styles.rowMain}>
                    <View style={styles.rowTop}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {route.transferStop?.name || 'Aktarma'} durağında aktarma
                      </Text>
                      <Text style={styles.rowTime}>{fmtClock(tLeg1End)}</Text>
                    </View>
                    <Text style={styles.rowSub}>
                      {transferWaitMin} dk bekleme ·{' '}
                      {transferWalkKm > 0 ? `${fmtWalkKm(transferWalkKm)} yürüme` : 'Aynı durak'}
                    </Text>
                  </View>
                </View>
              )}

              {transfer && renderBusLeg(leg2, l2, c2, leg2Min, tTransferEnd, 'leg2')}

              {endWalkMin > 0 && (
                <View style={[styles.row, styles.rowDivider]}>
                  <View style={styles.iconCircle}>
                    <Footprints size={17} color={SUB} />
                  </View>
                  <View style={styles.rowMain}>
                    <View style={styles.rowTop}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {endName} hedefine yürü
                      </Text>
                      <Text style={styles.rowTime}>{fmtClock(tLeg2End)}</Text>
                    </View>
                    <Text style={styles.rowSub}>
                      {endWalkMin} dk
                      {endWalkKm > 0 ? ` · ${fmtWalkKm(endWalkKm)}` : ''}
                    </Text>
                  </View>
                </View>
              )}
            </>
          )}

          <View style={[styles.row, styles.rowDivider]}>
            <View style={[styles.iconCircle, styles.destIcon]}>
              <Flag size={16} color={DEST} />
            </View>
            <View style={styles.rowMain}>
              <View style={styles.rowTop}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {endName}
                </Text>
                <Text style={[styles.rowTime, styles.rowTimeArrive]}>{fmtClock(tArrive)}</Text>
              </View>
              <Text style={styles.rowSub}>Varış noktası</Text>
            </View>
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
          onPress={startNavigation}
          accessibilityRole="button"
          accessibilityLabel={walkOnly ? 'Yürümeye başla' : 'Durağa git'}
        >
          <Navigation size={17} color={MINT_INK} />
          <Text style={styles.primaryBtnText}>
            {walkOnly ? 'Yürümeye Başla' : 'Durağa Git'}
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  pressed: { opacity: 0.82 },
  breadcrumb: {
    color: '#93A39D',
    fontSize: 12.5,
    fontWeight: '600',
    paddingHorizontal: 18
  },
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  mapBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  mapBtnText: { color: TEXT, fontSize: 13, fontWeight: '700' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 16 },
  eyebrow: { color: MINT, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
  title: { color: TEXT, fontSize: 19, fontWeight: '800', lineHeight: 24, marginTop: 4 },
  subtitle: { color: MUTED, fontSize: 12.5, fontWeight: '500', marginTop: 4 },
  card: {
    backgroundColor: CARD,
    borderRadius: 20,
    paddingHorizontal: 14,
    marginTop: 16
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 12
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: DIVIDER },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: INNER,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  destIcon: { backgroundColor: 'rgba(244,63,94,0.16)' },
  lineBadge: {
    minWidth: 38,
    height: 34,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  lineBadgeText: { fontSize: 13, fontWeight: '800' },
  rowMain: { flex: 1, minWidth: 0 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowTitle: { flex: 1, color: TEXT, fontSize: 15, fontWeight: '700', lineHeight: 19 },
  rowTime: { color: MUTED, fontSize: 12.5, fontWeight: '600' },
  rowTimeArrive: { color: MINT, fontWeight: '700' },
  rowSub: { color: MUTED, fontSize: 12.5, fontWeight: '500', marginTop: 2 },
  stopsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 7,
    alignSelf: 'flex-start'
  },
  stopsToggleText: { color: MINT, fontSize: 12, fontWeight: '700' },
  stopsList: { marginTop: 8, gap: 6 },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stopDot: { width: 5, height: 5, borderRadius: 3 },
  stopName: { flex: 1, color: SUB, fontSize: 12.5, fontWeight: '500' },
  primaryBtn: {
    marginTop: 16,
    height: 48,
    borderRadius: 999,
    backgroundColor: MINT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  primaryBtnText: { color: MINT_INK, fontSize: 14.5, fontWeight: '800' },
  emptyWrap: { paddingHorizontal: 18, paddingTop: 28, gap: 14 },
  emptyText: { color: MUTED, fontSize: 14, fontWeight: '600' }
});
