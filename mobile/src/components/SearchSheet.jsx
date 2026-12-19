import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import {
  Search,
  X,
  MapPin,
  Bus,
  Bookmark,
  ChevronRight,
  Crosshair
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { etusLines } from '../data/db';
import { POPULAR_PLACES } from '../data/popularPlaces';
import { searchPlacesOnline } from '../services/api';
import { getLineColor, getLineInk } from '../lib/lineColors';
import { useApp } from '../state/AppContext';
import { SkeletonList } from './StateViews';
import { colors, radius } from '../theme';

const isPlaceholder = (q) => !q || q.trim().length < 2;
const SUGGESTIONS = POPULAR_PLACES.slice(0, 3).map((place) => place.name);

export default function SearchSheet({
  visible,
  onClose,
  initialTarget = 'to',
  onSelect,
  onSelectLine,
  onUseMyLocation,
  onPickOnMap,
  canClose = true
}) {
  const { liveLocation, savedPlaces } = useApp();
  const insets = useSafeAreaInsets();

  const [target, setTarget] = useState(initialTarget);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [focused, setFocused] = useState(false);

  const inputRef = useRef(null);
  const requestIdRef = useRef(0);

  // Açılınca içeriği sıfırla; klavyeyi native slide bitince aç
  useEffect(() => {
    if (!visible) return undefined;
    setTarget(initialTarget);
    setQuery('');
    setResults([]);
    setSearching(false);
    setFocused(false);
    const timer = setTimeout(() => inputRef.current?.focus(), 260);
    return () => clearTimeout(timer);
  }, [visible, initialTarget]);

  useEffect(() => {
    if (!visible) return undefined;
    if (isPlaceholder(query)) {
      setResults([]);
      setSearching(false);
      return undefined;
    }
    const id = ++requestIdRef.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const list = await searchPlacesOnline(query, { userLocation: liveLocation });
        if (id === requestIdRef.current) setResults(list.filter((item) => item.type !== 'line'));
      } catch {
        if (id === requestIdRef.current) setResults([]);
      } finally {
        if (id === requestIdRef.current) setSearching(false);
      }
    }, 280);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, visible]);

  const hasQuery = !isPlaceholder(query);

  const lineMatches = useMemo(() => {
    if (target !== 'to') return [];
    const q = query.trim().toLocaleLowerCase('tr');
    if (!/^[0-9k][0-9a-z]{0,3}$/.test(q)) return [];
    return Object.values(etusLines)
      .filter((line) => line.code.toLocaleLowerCase('tr').startsWith(q))
      .slice(0, 5);
  }, [query, target]);

  const close = () => {
    if (canClose) onClose();
  };

  const pick = (place) => {
    onSelect?.(place, target);
    close();
  };

  const pickLine = (line) => {
    onSelectLine?.(line);
    close();
  };

  // Android geri tuşu: modal değil, ekran içi katman olduğu için kendimiz yakalıyoruz.
  useEffect(() => {
    if (!visible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canClose) onClose?.();
      return true;
    });
    return () => sub.remove();
  }, [visible, canClose, onClose]);

  if (!visible) return null;

  const showSkeleton = searching && results.length === 0 && lineMatches.length === 0;
  const showNoResults =
    hasQuery && !searching && results.length === 0 && lineMatches.length === 0;

  return (
    <View style={styles.root}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Kapat" />

      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        pointerEvents="box-none"
      >
        <View
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}
          accessibilityViewIsModal
        >
          <View style={styles.grabberBox}>
            <View style={styles.grabber} />
          </View>

          <View style={styles.header}>
            <Text
              style={styles.title}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
            >
              {target === 'from' ? 'Nereden başlıyorsun?' : 'Nereye gidiyorsun?'}
            </Text>
            <Pressable
              onPress={close}
              hitSlop={6}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Kapat"
            >
              <X size={19} color={colors.text} />
            </Pressable>
          </View>

          <View style={styles.targetRow} accessibilityRole="tablist">
            <Pressable
              style={({ pressed }) => [
                styles.targetBtn,
                target === 'from' && styles.targetBtnActive,
                pressed && styles.pressed
              ]}
              onPress={() => {
                setTarget('from');
                setQuery('');
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: target === 'from' }}
              accessibilityLabel="Nereden"
            >
              <View style={[styles.targetDot, { backgroundColor: colors.text }]} />
              <Text style={[styles.targetText, target === 'from' && styles.targetTextActive]}>
                Nereden
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.targetBtn,
                target === 'to' && styles.targetBtnActive,
                pressed && styles.pressed
              ]}
              onPress={() => {
                setTarget('to');
                setQuery('');
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: target === 'to' }}
              accessibilityLabel="Nereye"
            >
              <View style={[styles.targetDot, { backgroundColor: '#F87171' }]} />
              <Text style={[styles.targetText, target === 'to' && styles.targetTextActive]}>
                Nereye
              </Text>
            </Pressable>
          </View>

          <View style={[styles.inputWrap, focused && styles.inputWrapFocused]}>
            <Search size={18} color={focused ? colors.text : colors.muted} />
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={query}
              onChangeText={setQuery}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={
                target === 'from' ? 'Kalkış yeri, durak veya adres ara' : 'Durak, yer veya hat ara'
              }
              placeholderTextColor={colors.muted}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              selectionColor="#93C5FD"
              accessibilityLabel="Arama"
            />
            {searching ? <ActivityIndicator size="small" color={colors.muted} /> : null}
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={10}
                style={styles.clearBtn}
                accessibilityRole="button"
                accessibilityLabel="Aramayı temizle"
              >
                <X size={15} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            style={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {showSkeleton ? (
              <View style={styles.skeletonWrap}>
                <Text style={styles.sectionTitle}>SONUÇLAR</Text>
                <SkeletonList count={3} />
              </View>
            ) : null}

            {lineMatches.length > 0 ? (
              <Section title="HATLAR">
                {lineMatches.map((line) => {
                  const lineColor = getLineColor(line.code, line.color);
                  return (
                    <Row
                      key={`line_${line.code}`}
                      onPress={() => pickLine(line)}
                      icon={
                        <View style={[styles.lineBadgeLg, { backgroundColor: lineColor }]}>
                          <Text style={[styles.lineBadgeText, { color: getLineInk(lineColor) }]}>
                            {line.code}
                          </Text>
                        </View>
                      }
                      title={line.directions?.[0]?.headSign || `Hat ${line.code}`}
                      subtitle={`${line.directions?.length || 1} yön · Güzergahı haritada gör`}
                    />
                  );
                })}
              </Section>
            ) : null}

            {results.length > 0 ? (
              <Section title="SONUÇLAR">
                {results.map((item, idx) => (
                  <Row
                    key={`res_${idx}_${item.name}`}
                    onPress={() => pick(item)}
                    icon={
                      item.type === 'stop' ? (
                        <View style={[styles.rowIcon, styles.rowIconStop]}>
                          <Bus size={17} color="#93C5FD" />
                        </View>
                      ) : (
                        <View style={[styles.rowIcon, styles.rowIconPlace]}>
                          <MapPin size={17} color="#FCA5A5" />
                        </View>
                      )
                    }
                    title={item.name}
                    subtitle={item.detail || (item.type === 'stop' ? 'ETUS Durağı' : 'Edirne')}
                  />
                ))}
              </Section>
            ) : null}

            {showNoResults ? (
              <View style={styles.empty}>
                <View style={styles.emptyIcon}>
                  <Search size={22} color={colors.muted} />
                </View>
                <Text style={styles.emptyTitle}>Sonuç bulunamadı</Text>
                <Text style={styles.emptySub}>
                  “{query.trim()}” için bir yer veya durak bulamadık. Farklı bir isim ya da hat
                  kodu dene.
                </Text>
                <Text style={styles.suggestLabel}>Bunları deneyebilirsin</Text>
                <View style={styles.suggestRow}>
                  {SUGGESTIONS.map((name) => (
                    <Pressable
                      key={name}
                      onPress={() => setQuery(name)}
                      style={({ pressed }) => [styles.suggestChip, pressed && styles.pressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`${name} ara`}
                    >
                      <Text style={styles.suggestChipText}>{name}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {!hasQuery ? (
              <>
                {(onUseMyLocation || onPickOnMap) && (
                  <View style={styles.quickRow}>
                    {onUseMyLocation && (
                      <Pressable
                        style={({ pressed }) => [styles.quickPill, pressed && styles.pressed]}
                        onPress={() => {
                          close();
                          onUseMyLocation(target);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Konumumu kullan"
                      >
                        <View style={styles.quickPillIcon}>
                          <Crosshair size={16} color={colors.text} />
                        </View>
                        <Text style={styles.quickPillText} numberOfLines={1}>
                          Konumum
                        </Text>
                      </Pressable>
                    )}
                    {onPickOnMap && (
                      <Pressable
                        style={({ pressed }) => [styles.quickPill, pressed && styles.pressed]}
                        onPress={() => {
                          close();
                          onPickOnMap(target);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Haritadan seç"
                      >
                        <View style={styles.quickPillIcon}>
                          <MapPin size={16} color={colors.text} />
                        </View>
                        <Text style={styles.quickPillText} numberOfLines={1}>
                          Haritadan Seç
                        </Text>
                      </Pressable>
                    )}
                  </View>
                )}

                {savedPlaces.length > 0 && (
                  <Section title="KAYDEDİLENLER">
                    <View style={styles.chipRow}>
                      {savedPlaces.slice(0, 6).map((place, idx) => (
                        <Pressable
                          key={`saved_${idx}_${place.name}`}
                          style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                          onPress={() => pick(place)}
                          accessibilityRole="button"
                          accessibilityLabel={`Kaydedilen yer: ${place.name}`}
                        >
                          <Bookmark size={13} color="#FBBF24" />
                          <Text style={styles.chipText} numberOfLines={1}>
                            {place.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </Section>
                )}

                <Section title="POPÜLER NOKTALAR">
                  {POPULAR_PLACES.map((place) => (
                    <Row
                      key={place.id}
                      onPress={() => pick(place)}
                      icon={
                        <View style={[styles.rowIcon, styles.rowIconPlace]}>
                          <MapPin size={17} color="#FCA5A5" />
                        </View>
                      }
                      title={place.name}
                      subtitle={place.subtitle}
                    />
                  ))}
                </Section>
              </>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function Section({ title, children }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function Row({ onPress, icon, title, subtitle }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}${subtitle ? `, ${subtitle}` : ''}`}
    >
      {icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <ChevronRight size={17} color={colors.dim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 3000,
    elevation: 30
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)'
  },
  pressed: { opacity: 0.82 },
  kav: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 16
  },
  grabberBox: { alignItems: 'center', paddingTop: 9, paddingBottom: 5 },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
    marginBottom: 12
  },
  title: { flex: 1, color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center'
  },
  targetRow: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: 10
  },
  targetBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  targetBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)'
  },
  targetDot: { width: 8, height: 8, borderRadius: 4 },
  targetText: { color: colors.muted, fontSize: 13.5, fontWeight: '700' },
  targetTextActive: { color: colors.text, fontWeight: '800' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.045)',
    paddingLeft: 14,
    paddingRight: 8
  },
  inputWrapFocused: {
    borderColor: 'rgba(147,197,253,0.55)',
    backgroundColor: 'rgba(255,255,255,0.07)'
  },
  input: { flex: 1, color: colors.text, fontSize: 15.5, fontWeight: '600', paddingVertical: 0 },
  clearBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)'
  },
  scroll: { marginTop: 12, flexShrink: 1 },
  scrollContent: { paddingBottom: 8 },
  skeletonWrap: { marginBottom: 12, gap: 8 },
  section: { marginBottom: 14, gap: 8 },
  sectionBody: { gap: 8 },
  sectionTitle: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    paddingHorizontal: 2
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 62,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.085)',
    borderColor: 'rgba(255,255,255,0.14)'
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  rowIconStop: { backgroundColor: 'rgba(96,165,250,0.12)' },
  rowIconPlace: { backgroundColor: 'rgba(248,113,113,0.12)' },
  rowTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rowSub: { color: colors.muted, fontSize: 11.5, marginTop: 2 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    maxWidth: '100%'
  },
  chipText: { color: colors.text, fontSize: 12.5, fontWeight: '600', maxWidth: 190 },
  lineBadgeLg: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  lineBadgeText: { fontSize: 12.5, fontWeight: '900' },
  quickRow: { flexDirection: 'row', gap: 9, marginBottom: 14 },
  quickPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: 1,
    borderColor: colors.border
  },
  quickPillIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  quickPillText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  empty: { alignItems: 'center', paddingTop: 24, paddingBottom: 28, paddingHorizontal: 8 },
  emptyIcon: {
    width: 50,
    height: 50,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10
  },
  emptyTitle: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  emptySub: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 280
  },
  suggestLabel: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 16,
    marginBottom: 8
  },
  suggestRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center'
  },
  suggestChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.border
  },
  suggestChipText: { color: colors.text, fontSize: 12.5, fontWeight: '600' }
});
