import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { X, Bookmark, Navigation, ChevronDown, ChevronUp, Bus, Footprints } from 'lucide-react-native';

import { useApp } from '../state/AppContext';
import { getLineColor } from '../lib/lineColors';
import { fmtDuration, fmtWalkKm, walkDistanceKm, walkMinutes } from '../lib/routeDisplay';
import { colors, radius } from '../theme';

export default function RouteSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { routes, selectedIdx, setSelectedIdx, toLocation, clearRoute, saveDestination } = useApp();
  const [stepsOpen, setStepsOpen] = useState(false);
  const snapPoints = useMemo(() => ['54%', '82%'], []);

  if (!routes?.length) return null;

  const activeRoute = routes[selectedIdx] || routes[0];
  const isTransfer = Boolean(activeRoute.isTransfer);
  const line1 = isTransfer
    ? activeRoute.line1 || activeRoute.legs?.[0]?.line || 'Hat'
    : activeRoute.name || activeRoute.lineCode || activeRoute.legs?.[0]?.line || 'Hat';
  const line2 = isTransfer ? activeRoute.line2 || activeRoute.legs?.[1]?.line : null;
  const color1 = activeRoute.color || '#3B82F6';
  const color2 = activeRoute.color2 || '#F59E0B';

  const startWalkKm = walkDistanceKm(activeRoute, 'start');
  const endWalkKm = walkDistanceKm(activeRoute, 'end');
  const startWalkMin = walkMinutes(activeRoute, 'start');
  const endWalkMin = walkMinutes(activeRoute, 'end');

  const startWalk = (route) => {
    const stop = route?.startStop;
    if (!stop?.lat || !stop?.lon) return;
    router.push({
      pathname: '/walk',
      params: {
        lat: String(stop.lat),
        lon: String(stop.lon),
        name: stop.name || 'Durak',
        line: String(route.legs?.[0]?.line || route.line1 || route.name || ''),
        color: String(route.color || '#3B82F6'),
        head: String(route.legs?.[0]?.headSign || route.description || '')
      }
    });
  };

  return (
    <BottomSheet
      index={0}
      snapPoints={snapPoints}
      enablePanDownToClose={false}
      enableDynamicSizing={false}
      backgroundStyle={styles.sheetBg}
      handleIndicatorStyle={styles.handle}
    >
      <View style={styles.header}>
        <Text style={styles.title}>Rotalar</Text>
        <Text style={styles.count}>{routes.length} seçenek</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={saveDestination} hitSlop={8} style={styles.iconBtn}>
          <Bookmark size={17} color={colors.muted} />
        </Pressable>
        <Pressable onPress={clearRoute} hitSlop={8} style={styles.iconBtn}>
          <X size={19} color={colors.muted} />
        </Pressable>
      </View>

      <BottomSheetScrollView
        style={styles.list}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 20 }]}
        showsVerticalScrollIndicator={false}
      >
        {routes.map((route, idx) => {
          const selected = idx === selectedIdx;
          const transfer = Boolean(route.isTransfer);
          const l1 = transfer
            ? route.line1 || route.legs?.[0]?.line || 'Hat'
            : route.name || route.lineCode || route.legs?.[0]?.line || 'Hat';
          const l2 = transfer ? route.line2 || route.legs?.[1]?.line : null;
          const c1 = route.color || '#3B82F6';
          const c2 = route.color2 || '#F59E0B';
          const walkLabel =
            startWalkKm > 0 ? `${fmtWalkKm(startWalkKm)} yürüme` : 'Durakta';

          return (
            <Pressable
              key={`route_${idx}`}
              style={[styles.card, selected && styles.cardSelected]}
              onPress={() => {
                setSelectedIdx(idx);
                setStepsOpen(false);
              }}
            >
              <View style={styles.cardMain}>
                <View style={styles.badges}>
                  <View style={[styles.badge, { backgroundColor: c1 }]}>
                    <Text style={styles.badgeText}>{l1}</Text>
                  </View>
                  {l2 && (
                    <>
                      <Text style={styles.arrow}>→</Text>
                      <View style={[styles.badge, { backgroundColor: c2 }]}>
                        <Text style={styles.badgeText}>{l2}</Text>
                      </View>
                    </>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.titleRow}>
                    <Text style={styles.duration}>{fmtDuration(route.totalTime)}</Text>
                    {idx === 0 && <Text style={styles.fastest}>En hızlı</Text>}
                  </View>
                  <Text style={styles.meta} numberOfLines={1}>
                    {route.startStop?.name || 'Biniş durağı'}
                    {transfer ? ` → ${route.transferStop?.name || 'Aktarma'}` : ''}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {route.endStop?.name || 'İniş durağı'} · {transfer ? 'Aktarmalı' : 'Aktarmasız'} ·{' '}
                    {walkLabel}
                  </Text>
                </View>
              </View>

              {selected && (
                <View style={styles.detail}>
                  <View style={styles.timelineRow}>
                    <View style={[styles.dot, { backgroundColor: colors.text }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.stepLabel}>Biniş</Text>
                      <Text style={styles.stepName}>{route.startStop?.name || 'Biniş durağı'}</Text>
                    </View>
                    <Text style={styles.stepSide}>
                      {startWalkKm > 0 ? `${fmtWalkKm(startWalkKm)} · ${startWalkMin} dk` : 'Durakta'}
                    </Text>
                  </View>

                  <View style={styles.trackRow}>
                    <View style={[styles.trackDot, { backgroundColor: c1 }]} />
                    <Bus size={14} color={colors.muted} />
                    <Text style={styles.trackText}>
                      {l1}
                      {l2 ? ` → ${l2}` : ''}
                    </Text>
                  </View>

                  {transfer && (
                    <View style={styles.timelineRow}>
                      <View style={[styles.dot, { backgroundColor: '#F59E0B' }]} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.stepLabel}>Aktarma</Text>
                        <Text style={styles.stepName}>
                          {route.transferStop?.name || 'Aktarma durağı'}
                        </Text>
                      </View>
                      <Text style={styles.stepSide}>
                        {Number(route.transferWalkDistance) > 0
                          ? fmtWalkKm(route.transferWalkDistance)
                          : 'Aynı durak'}
                      </Text>
                    </View>
                  )}

                  <View style={styles.timelineRow}>
                    <View style={[styles.dot, { backgroundColor: '#F87171' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.stepLabel}>İniş</Text>
                      <Text style={styles.stepName}>{route.endStop?.name || 'İniş durağı'}</Text>
                    </View>
                    <Text style={styles.stepSide}>
                      {endWalkKm > 0 ? `${fmtWalkKm(endWalkKm)} · ${endWalkMin} dk` : 'Hedefe yakın'}
                    </Text>
                  </View>

                  {stepsOpen && (
                    <View style={styles.stepsBox}>
                      {startWalkKm > 0 && (
                        <Text style={styles.stepLine}>
                          <Footprints size={12} color={colors.muted} /> {route.startStop?.name || 'Durak'}{' '}
                          durağına yürü ({startWalkMin} dk)
                        </Text>
                      )}
                      <Text style={styles.stepLine}>
                        <Bus size={12} color={colors.muted} /> {l1} hattına bin
                        {route.legs?.[0]?.stops?.length
                          ? ` · ${route.legs[0].stops.length} durak`
                          : ''}
                      </Text>
                      {transfer && (
                        <Text style={styles.stepLine}>
                          <Bus size={12} color={colors.muted} /> {route.transferStop?.name} durağında{' '}
                          {l2} hattına aktarma yap
                        </Text>
                      )}
                      <Text style={styles.stepLine}>
                        <Bus size={12} color={colors.muted} /> {route.endStop?.name} durağında in
                      </Text>
                      {endWalkKm > 0 && (
                        <Text style={styles.stepLine}>
                          <Footprints size={12} color={colors.muted} /> Hedefe yürü (
                          {fmtWalkKm(endWalkKm)} · {endWalkMin} dk)
                        </Text>
                      )}
                      <Text style={styles.stepLine}>Varış: {toLocation?.name || 'Hedef'}</Text>
                    </View>
                  )}

                  <View style={styles.actions}>
                    <Pressable style={styles.goBtn} onPress={() => startWalk(route)}>
                      <Navigation size={15} color={colors.bg} />
                      <Text style={styles.goBtnText}>Durağa Git</Text>
                    </Pressable>
                    <Pressable style={styles.stepsBtn} onPress={() => setStepsOpen((v) => !v)}>
                      <Text style={styles.stepsBtnText}>
                        {stepsOpen ? 'Adımları gizle' : 'Adımları göster'}
                      </Text>
                      {stepsOpen ? (
                        <ChevronUp size={15} color={colors.muted} />
                      ) : (
                        <ChevronDown size={15} color={colors.muted} />
                      )}
                    </Pressable>
                  </View>
                </View>
              )}
            </Pressable>
          );
        })}
      </BottomSheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheetBg: {
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24
  },
  handle: { backgroundColor: 'rgba(255,255,255,0.22)', width: 40 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingTop: 2,
    marginBottom: 8
  },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  count: { color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)'
  },
  list: { paddingHorizontal: 14 },
  listContent: { gap: 8, paddingTop: 4 },
  card: {
    padding: 11,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  cardSelected: { borderColor: 'rgba(255,255,255,0.35)', backgroundColor: 'rgba(255,255,255,0.07)' },
  cardMain: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7, minWidth: 26, alignItems: 'center' },
  badgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  arrow: { color: colors.muted, fontSize: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  duration: { color: colors.text, fontSize: 14, fontWeight: '800' },
  fastest: {
    color: colors.text,
    fontSize: 9.5,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.12)'
  },
  meta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  detail: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.borderSubtle, gap: 8 },
  timelineRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  stepLabel: { color: colors.dim, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.4 },
  stepName: { color: colors.text, fontSize: 12.5, fontWeight: '600' },
  stepSide: { color: colors.muted, fontSize: 10.5 },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 3,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
    paddingVertical: 2
  },
  trackDot: { width: 6, height: 6, borderRadius: 3 },
  trackText: { color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  stepsBox: {
    gap: 6,
    padding: 9,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  stepLine: { color: colors.muted, fontSize: 11.5, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  goBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.text
  },
  goBtnText: { color: colors.bg, fontSize: 12.5, fontWeight: '800' },
  stepsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  stepsBtnText: { color: colors.text, fontSize: 12, fontWeight: '600' }
});
