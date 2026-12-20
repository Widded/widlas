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
  Bookmark,
  Bus,
  ChevronDown,
  ChevronRight,
  Crosshair,
  GraduationCap,
  MapPin,
  Search,
  ShoppingBag,
  X
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { etusLines } from '../data/db';
import { POPULAR_PLACES } from '../data/popularPlaces';
import { searchPlacesOnline } from '../services/api';
import { getLineColor, getLineInk } from '../lib/lineColors';
import { useApp } from '../state/AppContext';
import { SkeletonList } from './StateViews';

const BG = '#0F1413';
const CARD = '#1B2120';
const INNER = '#222726';
const TEXT = '#E6ECE9';
const SUB = '#BCC9C6';
const MUTED = '#8C9D9D';
const MINT = '#5EEAD4';
const GREEN = '#34D399';
const DIVIDER = 'rgba(255,255,255,0.055)';

const POPULAR_ICONS = {
  p1: MapPin,
  p2: GraduationCap,
  p3: ShoppingBag,
  p4: Bus
};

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
  const { liveLocation, savedPlaces, fromLocation, toLocation } = useApp();
  const insets = useSafeAreaInsets();

  const [target, setTarget] = useState(initialTarget);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showSaved, setShowSaved] = useState(false);

  const inputRef = useRef(null);
  const requestIdRef = useRef(0);

  // Açılınca içeriği sıfırla; klavyeyi native slide bitince aç
  useEffect(() => {
    if (!visible) return undefined;
    setTarget(initialTarget);
    setQuery('');
    setResults([]);
    setSearching(false);
    setShowSaved(false);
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
    // Kalkış seçildi ve henüz varış yoksa paneli kapatma; doğrudan varış aramasına geç.
    if (target === 'from' && !toLocation?.lat) {
      setTarget('to');
      setQuery('');
      setResults([]);
      setShowSaved(false);
      setTimeout(() => inputRef.current?.focus(), 80);
      return;
    }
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

  const toggleTarget = () => {
    setTarget((prev) => (prev === 'to' ? 'from' : 'to'));
    setQuery('');
    setTimeout(() => inputRef.current?.focus(), 50);
  };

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
              <X size={18} color={TEXT} />
            </Pressable>
          </View>

          <View style={styles.originRow}>
            <View style={styles.originDot} />
            <Text style={styles.originLabel}>Kalkış:</Text>
            <Text style={styles.originName} numberOfLines={1}>
              {fromLocation?.name || 'Mevcut Konumum'}
            </Text>
            <Pressable
              style={({ pressed }) => [styles.changeBtn, pressed && styles.pressed]}
              onPress={toggleTarget}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={target === 'to' ? 'Kalkışı değiştir' : 'Varışı değiştir'}
            >
              <Text style={styles.changeText}>{target === 'to' ? 'Değiştir' : 'Vazgeç'}</Text>
              {target === 'to' ? <ChevronDown size={14} color={MINT} /> : null}
            </Pressable>
          </View>

          <View style={styles.inputPill}>
            <Search size={17} color={MUTED} />
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={query}
              onChangeText={setQuery}
              placeholder={
                target === 'from' ? 'Kalkış yeri, durak veya adres ara' : 'Durak, yer veya hat ara'
              }
              placeholderTextColor={SUB}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              selectionColor={MINT}
              accessibilityLabel="Arama"
            />
            {searching ? <ActivityIndicator size="small" color={MUTED} /> : null}
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={8}
                style={styles.clearBtn}
                accessibilityRole="button"
                accessibilityLabel="Aramayı temizle"
              >
                <X size={14} color={MUTED} />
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
                      <View style={styles.rowIcon}>
                        {item.type === 'stop' ? (
                          <Bus size={17} color={MINT} />
                        ) : (
                          <MapPin size={17} color={MINT} />
                        )}
                      </View>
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
                  <Search size={22} color={MINT} />
                </View>
                <Text style={styles.emptyTitle}>Sonuç bulunamadı</Text>
                <Text style={styles.emptySub}>
                  "{query.trim()}" için bir yer veya durak bulamadık. Farklı bir isim ya da hat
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
                <View style={styles.quickRow}>
                  {onUseMyLocation && (
                    <Pressable
                      style={({ pressed }) => [styles.quickPill, pressed && styles.pressed]}
                      onPress={() => {
                        onUseMyLocation(target);
                        if (target === 'from' && !toLocation?.lat) {
                          setTarget('to');
                          setQuery('');
                          setShowSaved(false);
                          setTimeout(() => inputRef.current?.focus(), 80);
                        } else {
                          close();
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Konumumu kullan"
                    >
                      <Crosshair size={14} color={MINT} />
                      <Text
                        style={styles.quickPillText}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                      >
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
                      <MapPin size={14} color={MINT} />
                      <Text
                        style={styles.quickPillText}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                      >
                        Haritadan Seç
                      </Text>
                    </Pressable>
                  )}
                  <Pressable
                    style={({ pressed }) => [
                      styles.quickPill,
                      showSaved && styles.quickPillActive,
                      pressed && styles.pressed
                    ]}
                    onPress={() => setShowSaved((v) => !v)}
                    accessibilityRole="button"
                    accessibilityLabel="Kaydedilen yerleri göster"
                  >
                    <Bookmark size={14} color={MINT} />
                    <Text
                      style={styles.quickPillText}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      Kaydedilenler
                    </Text>
                  </Pressable>
                </View>

                {showSaved ? (
                  <Section title="KAYDEDİLENLER">
                    {savedPlaces.length > 0 ? (
                      savedPlaces.slice(0, 6).map((place, idx) => (
                        <Row
                          key={`saved_${idx}_${place.name}`}
                          onPress={() => pick(place)}
                          icon={
                            <View style={styles.rowIcon}>
                              <Bookmark size={16} color={MINT} />
                            </View>
                          }
                          title={place.name}
                          subtitle={place.detail || ''}
                        />
                      ))
                    ) : (
                      <Text style={styles.savedEmpty}>Henüz kaydedilmiş yer yok.</Text>
                    )}
                  </Section>
                ) : null}

                {POPULAR_PLACES.map((place) => {
                  const Icon = POPULAR_ICONS[place.id] || MapPin;
                  return (
                    <Row
                      key={place.id}
                      onPress={() => pick(place)}
                      icon={
                        <View style={styles.rowIcon}>
                          <Icon size={17} color={MINT} />
                        </View>
                      }
                      title={place.name}
                      subtitle={place.subtitle}
                    />
                  );
                })}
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
      <View>{children}</View>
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
        {subtitle ? (
          <Text style={styles.rowSub} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <ChevronRight size={18} color={MUTED} />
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
    backgroundColor: 'rgba(0,0,0,0.5)'
  },
  pressed: { opacity: 0.82 },
  kav: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '88%',
    backgroundColor: BG,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 16
  },
  grabberBox: { alignItems: 'center', paddingTop: 10, paddingBottom: 10 },
  grabber: { width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.16)' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10
  },
  title: { flex: 1, color: TEXT, fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  originRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: CARD,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10
  },
  originDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: GREEN },
  originLabel: { color: MUTED, fontSize: 13, fontWeight: '600' },
  originName: { flex: 1, color: TEXT, fontSize: 14, fontWeight: '800' },
  changeBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 2 },
  changeText: { color: MINT, fontSize: 12.5, fontWeight: '700' },
  inputPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    borderRadius: 999,
    backgroundColor: INNER,
    paddingLeft: 16,
    paddingRight: 10,
    marginBottom: 12
  },
  input: {
    flex: 1,
    color: TEXT,
    fontSize: 14.5,
    fontWeight: '600',
    paddingVertical: 0,
    paddingHorizontal: 0
  },
  clearBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)'
  },
  quickRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  quickPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: CARD,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)'
  },
  quickPillActive: { borderColor: 'rgba(94,234,212,0.45)' },
  quickPillText: { color: TEXT, fontSize: 11.5, fontWeight: '700', flexShrink: 1 },
  scroll: { flexShrink: 1 },
  scrollContent: { paddingBottom: 8 },
  skeletonWrap: { marginBottom: 12, gap: 8 },
  section: { marginBottom: 8 },
  sectionTitle: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    paddingHorizontal: 2,
    marginBottom: 4
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: DIVIDER
  },
  rowPressed: { opacity: 0.7 },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: INNER,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  lineBadgeLg: {
    width: 40,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  lineBadgeText: { fontSize: 12.5, fontWeight: '800' },
  rowTitle: { color: TEXT, fontSize: 15, fontWeight: '700', lineHeight: 19 },
  rowSub: { color: MUTED, fontSize: 12.5, fontWeight: '500', marginTop: 2 },
  savedEmpty: { color: MUTED, fontSize: 12.5, paddingVertical: 10, paddingHorizontal: 2 },
  empty: { alignItems: 'center', paddingTop: 20, paddingBottom: 24, paddingHorizontal: 8 },
  emptyIcon: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: INNER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10
  },
  emptyTitle: { color: TEXT, fontSize: 15.5, fontWeight: '800' },
  emptySub: {
    color: MUTED,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 280
  },
  suggestLabel: {
    color: MUTED,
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
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: CARD,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)'
  },
  suggestChipText: { color: TEXT, fontSize: 12.5, fontWeight: '600' }
});
