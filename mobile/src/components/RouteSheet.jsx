import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  X,
  Bookmark,
  Navigation,
  ChevronDown,
  ChevronUp,
  Bus,
  Footprints,
  Search,
  MapPin
} from 'lucide-react-native';

import { useApp } from '../state/AppContext';
import { NoBusState } from './StateViews';
import { calculateFare } from '../data/fares';
import { fmtDuration, fmtWalkKm, walkDistanceKm, walkMinutes } from '../lib/routeDisplay';
import { colors, radius } from '../theme';

const isWalkOnly = (route) =>
  Boolean(
    route?.isWalkOnly || route?.id === 'walk_only' || (!route?.isTransfer && route?.name === 'Sadece Yürü')
  );

const fmtTL = (amount) => `${Number(amount).toFixed(2).replace('.', ',')} ₺`;

export default function RouteSheet({ bottomInset = 0, onChangeOrigin, onChangeDestination }) {
  const router = useRouter();
  const { routes, noRoutes, selectedIdx, setSelectedIdx, toLocation, clearRoute, saveDestination } =
    useApp();
  const [stepsOpen, setStepsOpen] = useState(false);

  if (!routes?.length && !noRoutes) return null;

  if (!routes?.length) {
    return (
      <View style={[styles.sheet, { paddingBottom: bottomInset + 12 }]}>
        <View style={styles.header}>
          <Text style={styles.title}>Rotalar</Text>
          <Text style={styles.count}>Sonuç yok</Text>
          <View style={{ flex: 1 }} />
          <Pressable onPress={clearRoute} hitSlop={8} style={styles.iconBtn}>
            <X size={18} color={colors.muted} />
          </Pressable>
        </View>
        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        >
          <NoBusState
            title="Otobüs yok"
            description="Bu güzergâhta uygun bir otobüs seferi bulunamadı. Başlangıç veya varış noktasını değiştirip tekrar dene."
            primaryLabel="Başlangıcı Değiştir"
            primaryIcon={Search}
            onPrimary={onChangeOrigin}
            secondaryLabel="Hedefi Değiştir"
            secondaryIcon={MapPin}
            onSecondary={onChangeDestination}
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

  return (
    <View style={[styles.sheet, { paddingBottom: bottomInset + 12 }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Rotalar</Text>
        <Text style={styles.count}>{routes.length} seçenek</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={saveDestination} hitSlop={8} style={styles.iconBtn}>
          <Bookmark size={16} color={colors.muted} />
        </Pressable>
        <Pressable onPress={clearRoute} hitSlop={8} style={styles.iconBtn}>
          <X size={18} color={colors.muted} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      >
        {routes.map((route, idx) => {
          const selected = idx === selectedIdx;
          const walkOnly = isWalkOnly(route);
          const transfer = Boolean(route.isTransfer);
          const l1 = transfer
            ? route.line1 || route.legs?.[0]?.line || 'Hat'
            : route.name || route.lineCode || route.legs?.[0]?.line || 'Hat';
          const l2 = transfer ? route.line2 || route.legs?.[1]?.line || 'Hat' : null;
          const c1 = route.color || '#3B82F6';
          const c2 = route.color2 || '#F59E0B';
          const legs = route.legs || [];

          const startWalkKm = walkDistanceKm(route, 'start');
          const endWalkKm = walkDistanceKm(route, 'end');
          const startWalkMin = walkMinutes(route, 'start');
          const endWalkMin = walkMinutes(route, 'end');
          const transferWalkKm =
            Number(route.transferWalkDistance) > 0 ? Number(route.transferWalkDistance) : 0;
          const transferWaitMin = transfer ? Math.round(Number(route.transferWaitMins) || 0) : 0;
          const totalWalkMin = startWalkMin + endWalkMin;
          const fare = calculateFare('tam', transfer);
          const studentFare = calculateFare('ogrenci', transfer);

          return (
            <Pressable
              key={`route_${idx}`}
              style={[styles.card, selected && styles.cardSelected]}
              onPress={() => {
                setSelectedIdx(idx);
                setStepsOpen(false);
              }}
            >
              <View style={styles.cardTop}>
                {walkOnly ? (
                  <View style={[styles.walkIcon, selected && styles.walkIconActive]}>
                    <Footprints size={14} color={selected ? colors.bg : colors.text} />
                  </View>
                ) : (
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
                )}
                <Text style={styles.duration}>{fmtDuration(route.totalTime)}</Text>
                {idx === 0 && <Text style={styles.fastest}>En hızlı</Text>}
                <View style={{ flex: 1 }} />
                <Text style={styles.fareTop}>{walkOnly ? 'Ücretsiz' : fmtTL(fare)}</Text>
              </View>

              <Text style={styles.routePath} numberOfLines={1}>
                {walkOnly
                  ? `${toLocation?.name || 'Hedefe'} yürüyerek · ${fmtWalkKm(route.walkDistanceStart || 0) || '—'}`
                  : `${route.startStop?.name || 'Biniş'} → ${
                      transfer ? `${route.transferStop?.name || 'Aktarma'} → ` : ''
                    }${route.endStop?.name || 'İniş'}`}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {walkOnly
                  ? 'Otobüs beklemeden doğrudan yürüyüş'
                  : `${transfer ? 'Aktarmalı' : 'Aktarmasız'} · ${totalWalkMin} dk yürüme${
                      transfer ? ` · ${transferWaitMin} dk aktarma` : ''
                    }`}
              </Text>

              {selected && walkOnly && (
                <View style={styles.detail}>
                  <Text style={styles.note}>
                    {toLocation?.name || 'Hedef'} noktasına yürüyerek gidebilirsin; otobüs beklemezsin.
                  </Text>
                  <View style={styles.actions}>
                    <Pressable style={styles.goBtn} onPress={() => startWalkOnly(route)}>
                      <Navigation size={15} color={colors.bg} />
                      <Text style={styles.goBtnText}>Yürümeye Başla</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {selected && !walkOnly && (
                <View style={styles.detail}>
                  <View style={styles.timelineWrap}>
                    <View style={styles.timelineItem}>
                      <View style={[styles.dot, { backgroundColor: colors.text }]} />
                      <Text style={styles.timelineName} numberOfLines={1}>
                        <Text style={styles.timelineLabel}>Biniş  </Text>
                        {route.startStop?.name || 'Biniş durağı'}
                      </Text>
                      <Text style={styles.timelineSide}>
                        {startWalkMin > 0 ? `${startWalkMin} dk` : ''}
                      </Text>
                    </View>

                    <View style={styles.rideRow}>
                      <View style={[styles.rideLine, { backgroundColor: c1 }]} />
                      <Bus size={13} color={colors.muted} />
                      <Text style={styles.rideText} numberOfLines={1}>
                        {l1}
                        {legs[0]?.minutes ? ` · ${legs[0].minutes} dk` : ''}
                        {l2
                          ? `  →  ${l2}${legs[1]?.minutes ? ` · ${legs[1].minutes} dk` : ''}`
                          : ''}
                      </Text>
                      {transferWaitMin > 0 && (
                        <Text style={styles.timelineSide}>~{transferWaitMin} dk</Text>
                      )}
                    </View>

                    {transfer && (
                      <View style={styles.timelineItem}>
                        <View style={[styles.dot, { backgroundColor: '#F59E0B' }]} />
                        <Text style={styles.timelineName} numberOfLines={1}>
                          <Text style={styles.timelineLabel}>Aktarma  </Text>
                          {route.transferStop?.name || 'Aktarma durağı'}
                        </Text>
                        <Text style={styles.timelineSide}>
                          {transferWalkKm > 0 ? fmtWalkKm(transferWalkKm) : ''}
                        </Text>
                      </View>
                    )}

                    <View style={styles.timelineItem}>
                      <View style={[styles.dot, { backgroundColor: '#F87171' }]} />
                      <Text style={styles.timelineName} numberOfLines={1}>
                        <Text style={styles.timelineLabel}>İniş  </Text>
                        {route.endStop?.name || 'İniş durağı'}
                      </Text>
                      <Text style={styles.timelineSide}>
                        {endWalkMin > 0 ? `${endWalkMin} dk` : ''}
                      </Text>
                    </View>
                  </View>

                  {stepsOpen && (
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
                          legs[0]?.headSign ? ` (${legs[0].headSign})` : ''
                        }${
                          legs[0]?.stopCount || legs[0]?.stops?.length
                            ? ` · ${legs[0].stopCount || legs[0].stops.length} durak`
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
                              legs[1]?.headSign ? ` (${legs[1].headSign})` : ''
                            }${
                              legs[1]?.stopCount || legs[1]?.stops?.length
                                ? ` · ${legs[1].stopCount || legs[1].stops.length} durak`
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
                  )}

                  <View style={styles.actions}>
                    <Pressable style={styles.goBtn} onPress={() => startWalk(route)}>
                      <Navigation size={15} color={colors.bg} />
                      <Text style={styles.goBtnText}>Durağa Git</Text>
                    </Pressable>
                    <Pressable style={styles.stepsBtn} onPress={() => setStepsOpen((v) => !v)}>
                      <Text style={styles.stepsBtnText}>
                        {stepsOpen ? 'Adımları gizle' : 'Adımlar'}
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
      </ScrollView>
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

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '54%',
    backgroundColor: 'rgba(13, 16, 22, 0.98)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 12,
    paddingHorizontal: 14
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, marginBottom: 10 },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  count: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.06)',
    overflow: 'hidden'
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)'
  },
  list: { flexShrink: 1 },
  listContent: { gap: 8, paddingBottom: 4 },
  card: {
    padding: 11,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  cardSelected: { borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(255,255,255,0.06)' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7, minWidth: 26, alignItems: 'center' },
  badgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  arrow: { color: colors.muted, fontSize: 11 },
  walkIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  walkIconActive: { backgroundColor: colors.text },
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
  fareTop: { color: colors.text, fontSize: 12, fontWeight: '700' },
  routePath: { color: colors.text, fontSize: 12, fontWeight: '600', marginTop: 7 },
  meta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  detail: { marginTop: 9, paddingTop: 9, borderTopWidth: 1, borderTopColor: colors.borderSubtle, gap: 8 },
  timelineWrap: { gap: 5 },
  timelineItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  timelineLabel: { color: colors.dim, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.3 },
  timelineName: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '600' },
  timelineSide: { color: colors.muted, fontSize: 10.5, fontWeight: '600' },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 3,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
    paddingVertical: 1
  },
  rideLine: { width: 6, height: 6, borderRadius: 3 },
  rideText: { flex: 1, color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  note: { color: colors.muted, fontSize: 11.5, lineHeight: 17 },
  stepsBox: {
    gap: 6,
    padding: 9,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  stepLine: { flex: 1, color: colors.muted, fontSize: 11.5, lineHeight: 17 },
  stepArrive: { color: colors.text, fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  fareNote: { color: colors.dim, fontSize: 10.5, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8 },
  goBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.text
  },
  goBtnText: { color: colors.bg, fontSize: 12.5, fontWeight: '800' },
  stepsBtn: {
    width: 124,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  stepsBtnText: { color: colors.text, fontSize: 12, fontWeight: '600' }
});
