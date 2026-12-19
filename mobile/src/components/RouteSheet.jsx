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
  Clock,
  CreditCard
} from 'lucide-react-native';

import { useApp } from '../state/AppContext';
import { calculateFare } from '../data/fares';
import { fmtDuration, fmtWalkKm, walkDistanceKm, walkMinutes } from '../lib/routeDisplay';
import { colors, radius } from '../theme';

const isWalkOnly = (route) =>
  Boolean(
    route?.isWalkOnly || route?.id === 'walk_only' || (!route?.isTransfer && route?.name === 'Sadece Yürü')
  );

const fmtTL = (amount) => `${Number(amount).toFixed(2).replace('.', ',')} ₺`;

export default function RouteSheet({ bottomInset = 0 }) {
  const router = useRouter();
  const { routes, selectedIdx, setSelectedIdx, toLocation, clearRoute, saveDestination } = useApp();
  const [stepsOpen, setStepsOpen] = useState(false);

  if (!routes?.length) return null;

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
    <View style={[styles.sheet, { paddingBottom: bottomInset + 14 }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Rotalar</Text>
        <Text style={styles.count} numberOfLines={1}>
          {routes.length} seçenek{toLocation?.name ? ` · ${toLocation.name}` : ''}
        </Text>
        <Pressable onPress={saveDestination} hitSlop={8} style={styles.iconBtn}>
          <Bookmark size={17} color={colors.muted} />
        </Pressable>
        <Pressable onPress={clearRoute} hitSlop={8} style={styles.iconBtn}>
          <X size={19} color={colors.muted} />
        </Pressable>
      </View>

      <ScrollView style={styles.list} contentContainerStyle={{ gap: 8 }}>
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
          const rideMin = legs.length
            ? legs.reduce((sum, leg) => sum + (Number(leg.minutes) || 0), 0)
            : Math.max(0, (Number(route.busTimeMins) || 0) - transferWaitMin);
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
              <View style={styles.cardMain}>
                {walkOnly ? (
                  <View style={[styles.walkIcon, selected && styles.walkIconActive]}>
                    <Footprints size={17} color={selected ? colors.bg : colors.text} />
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
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.titleRow}>
                    <Text style={styles.duration}>{fmtDuration(route.totalTime)}</Text>
                    {idx === 0 && <Text style={styles.fastest}>En hızlı</Text>}
                    {walkOnly && <Text style={styles.tag}>Otobüssüz</Text>}
                  </View>
                  <Text style={styles.meta} numberOfLines={1}>
                    {walkOnly
                      ? `${fmtWalkKm(route.walkDistanceStart || 0) || '—'} · ${toLocation?.name || 'Hedefe'} yürüyerek`
                      : `${route.startStop?.name || 'Biniş'} → ${
                          transfer ? `${route.transferStop?.name || 'Aktarma'} → ` : ''
                        }${route.endStop?.name || 'İniş'}`}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {walkOnly
                      ? 'Otobüs beklemeden doğrudan yürüyüş'
                      : `${transfer ? 'Aktarmalı' : 'Aktarmasız'} · ${totalWalkMin} dk yürüme · ${fmtTL(fare)}`}
                  </Text>
                </View>
              </View>

              {selected && walkOnly && (
                <View style={styles.detail}>
                  <View style={styles.breakdown}>
                    <Stat
                      icon={Footprints}
                      value={fmtWalkKm(route.walkDistanceStart || 0) || '—'}
                      label="Mesafe"
                    />
                    <Stat icon={Clock} value={fmtDuration(route.totalTime)} label="Süre" />
                    <Stat icon={CreditCard} value="Ücretsiz" label="Ücret" />
                  </View>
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
                  <View style={styles.breakdown}>
                    <Stat icon={Footprints} value={`${totalWalkMin} dk`} label="Yürüme" />
                    <Stat icon={Bus} value={`${rideMin} dk`} label="Otobüs" />
                    {transfer ? (
                      <Stat icon={Clock} value={`${transferWaitMin} dk`} label="Aktarma" />
                    ) : (
                      <Stat icon={Clock} value={fmtDuration(route.totalTime)} label="Toplam" />
                    )}
                  </View>

                  <View style={styles.fareRow}>
                    <CreditCard size={14} color={colors.muted} />
                    <Text style={styles.fareText}>
                      Tam {fmtTL(fare)} · Öğrenci {fmtTL(studentFare)}
                      {transfer ? ' (aktarmalı)' : ''}
                    </Text>
                  </View>

                  <View style={styles.timelineRow}>
                    <View style={[styles.dot, { backgroundColor: colors.text }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.stepLabel}>BİNİŞ</Text>
                      <Text style={styles.stepName}>{route.startStop?.name || 'Biniş durağı'}</Text>
                    </View>
                    <Text style={styles.stepSide}>
                      {startWalkKm > 0
                        ? `${fmtWalkKm(startWalkKm)} · ${startWalkMin} dk`
                        : 'Duraktasın'}
                    </Text>
                  </View>

                  <View style={styles.trackRow}>
                    <View style={[styles.trackDot, { backgroundColor: c1 }]} />
                    <Bus size={14} color={colors.muted} />
                    <Text style={styles.trackText} numberOfLines={1}>
                      {l1}
                      {legs[0]?.minutes ? ` · ${legs[0].minutes} dk` : ''}
                      {l2
                        ? `  →  ${l2}${legs[1]?.minutes ? ` · ${legs[1].minutes} dk` : ''}`
                        : ''}
                    </Text>
                  </View>

                  {transfer && (
                    <View style={styles.timelineRow}>
                      <View style={[styles.dot, { backgroundColor: '#F59E0B' }]} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.stepLabel}>AKTARMA</Text>
                        <Text style={styles.stepName}>
                          {route.transferStop?.name || 'Aktarma durağı'}
                        </Text>
                      </View>
                      <Text style={styles.stepSide}>
                        {transferWalkKm > 0
                          ? `${fmtWalkKm(transferWalkKm)} · ~${transferWaitMin} dk`
                          : `Aynı durak · ~${transferWaitMin} dk`}
                      </Text>
                    </View>
                  )}

                  <View style={styles.timelineRow}>
                    <View style={[styles.dot, { backgroundColor: '#F87171' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.stepLabel}>İNİŞ</Text>
                      <Text style={styles.stepName}>{route.endStop?.name || 'İniş durağı'}</Text>
                    </View>
                    <Text style={styles.stepSide}>
                      {endWalkKm > 0
                        ? `${fmtWalkKm(endWalkKm)} · ${endWalkMin} dk`
                        : 'Hedefe yakın'}
                    </Text>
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
      </ScrollView>
    </View>
  );
}

function Stat({ icon: Icon, value, label }) {
  return (
    <View style={styles.stat}>
      <Icon size={14} color={colors.muted} />
      <Text style={styles.statValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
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
    maxHeight: '62%',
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
  count: { flex: 1, color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)'
  },
  list: { flexShrink: 1 },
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
  walkIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  walkIconActive: { backgroundColor: colors.text },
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
  tag: {
    color: colors.muted,
    fontSize: 9.5,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.06)'
  },
  meta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  detail: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.borderSubtle, gap: 8 },
  breakdown: { flexDirection: 'row', gap: 6 },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  statValue: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
  statLabel: { color: colors.dim, fontSize: 9.5, fontWeight: '600' },
  fareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(255,255,255,0.03)'
  },
  fareText: { flex: 1, color: colors.muted, fontSize: 11, fontWeight: '600' },
  note: { color: colors.muted, fontSize: 11.5, lineHeight: 17 },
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
  trackText: { flex: 1, color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  stepsBox: {
    gap: 6,
    padding: 9,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  stepLine: { flex: 1, color: colors.muted, fontSize: 11.5, lineHeight: 17 },
  stepArrive: { color: colors.text, fontSize: 11.5, fontWeight: '600', marginTop: 2 },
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
