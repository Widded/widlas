import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View
} from 'react-native';
import {
  Search,
  X,
  MapPin,
  Bus,
  Bookmark,
  History,
  ChevronRight,
  Crosshair
} from 'lucide-react-native';

import { etusLines } from '../data/db';
import { POPULAR_PLACES } from '../data/popularPlaces';
import { searchPlacesOnline } from '../services/api';
import { getLineColor } from '../lib/lineColors';
import { useApp } from '../state/AppContext';
import { colors, radius } from '../theme';

const isPlaceholder = (q) => !q || q.trim().length < 2;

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
  const { liveLocation, savedPlaces, recentPlaces } = useApp();
  const { height: windowHeight } = useWindowDimensions();

  const [rendered, setRendered] = useState(visible);
  const [target, setTarget] = useState(initialTarget);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [focused, setFocused] = useState(false);

  const progress = useRef(new Animated.Value(0)).current;
  const inputRef = useRef(null);
  const requestIdRef = useRef(0);

  // Açılınca içeriği sıfırla ve Modal'ı monte et
  useEffect(() => {
    if (!visible) return;
    setTarget(initialTarget);
    setQuery('');
    setResults([]);
    setSearching(false);
    setFocused(false);
    setRendered(true);
  }, [visible, initialTarget]);

  // Mount olduktan sonra yay ile aç; kapanışta kısa süre aşağı kayıp unmount
  useEffect(() => {
    if (!rendered) return undefined;
    if (visible) {
      progress.setValue(0);
      Animated.spring(progress, {
        toValue: 1,
        useNativeDriver: true,
        damping: 24,
        stiffness: 260,
        mass: 0.9
      }).start();
      const timer = setTimeout(() => inputRef.current?.focus(), 240);
      return () => clearTimeout(timer);
    }
    Animated.timing(progress, {
      toValue: 0,
      duration: 190,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true
    }).start(({ finished }) => {
      if (finished) setRendered(false);
    });
    return undefined;
  }, [rendered, visible, progress]);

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

  const recentFiltered = recentPlaces.filter(
    (place) => !savedPlaces.some((saved) => saved.name === place.name)
  );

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

  if (!rendered) return null;

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [Math.max(windowHeight * 0.7, 420), 0]
  });

  return (
    <Modal
      visible={rendered}
      transparent
      animationType="none"
      onRequestClose={close}
    >
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        </Animated.View>

        <KeyboardAvoidingView
          style={styles.kav}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
        >
          <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]}>
            <View style={styles.grabberBox}>
              <View style={styles.grabber} />
            </View>

            <View style={styles.header}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.eyebrow}>
                  {target === 'from' ? 'KALKIŞ NOKTASI' : 'VARIŞ NOKTASI'}
                </Text>
                <Text style={styles.title}>
                  {target === 'from' ? 'Nereden başlıyorsun?' : 'Nereye gidiyorsun?'}
                </Text>
              </View>
              <Pressable onPress={close} hitSlop={10} style={styles.closeBtn}>
                <X size={18} color={colors.text} />
              </Pressable>
            </View>

            <View style={styles.targetRow}>
              <Pressable
                style={[styles.targetBtn, target === 'from' && styles.targetBtnActive]}
                onPress={() => {
                  setTarget('from');
                  setQuery('');
                }}
              >
                <View
                  style={[styles.targetDot, { backgroundColor: colors.text }]}
                />
                <Text style={[styles.targetText, target === 'from' && styles.targetTextActive]}>
                  Nereden
                </Text>
              </Pressable>
              <Pressable
                style={[styles.targetBtn, target === 'to' && styles.targetBtnActive]}
                onPress={() => {
                  setTarget('to');
                  setQuery('');
                }}
              >
                <View style={[styles.targetDot, { backgroundColor: '#F87171' }]} />
                <Text style={[styles.targetText, target === 'to' && styles.targetTextActive]}>
                  Nereye
                </Text>
              </Pressable>
            </View>

            <View style={[styles.inputWrap, focused && styles.inputWrapFocused]}>
              <Search size={17} color={focused ? colors.text : colors.muted} />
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
                returnKeyType="search"
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery('')} hitSlop={8}>
                  <X size={15} color={colors.muted} />
                </Pressable>
              )}
            </View>

            <ScrollView
              style={styles.scroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 14 }}
            >
              {searching && (
                <View style={styles.statusRow}>
                  <ActivityIndicator size="small" color={colors.muted} />
                  <Text style={styles.statusText}>Aranıyor…</Text>
                </View>
              )}

              {!searching && lineMatches.length > 0 && (
                <Section title="HATLAR">
                  {lineMatches.map((line) => (
                    <Row
                      key={`line_${line.code}`}
                      onPress={() => pickLine(line)}
                      icon={
                        <View
                          style={[
                            styles.lineBadgeLg,
                            { backgroundColor: getLineColor(line.code, line.color) }
                          ]}
                        >
                          <Text style={styles.lineBadgeText}>{line.code}</Text>
                        </View>
                      }
                      title={line.directions?.[0]?.headSign || `Hat ${line.code}`}
                      subtitle={`${line.directions?.length || 1} yön · Güzergahı haritada gör`}
                    />
                  ))}
                </Section>
              )}

              {!searching && hasQuery && results.length > 0 && (
                <Section title="SONUÇLAR">
                  {results.map((item, idx) => (
                    <Row
                      key={`res_${idx}_${item.name}`}
                      onPress={() => pick(item)}
                      icon={
                        <View style={styles.rowIcon}>
                          {item.type === 'stop' ? (
                            <Bus size={16} color={colors.muted} />
                          ) : (
                            <MapPin size={16} color={colors.muted} />
                          )}
                        </View>
                      }
                      title={item.name}
                      subtitle={item.detail || (item.type === 'stop' ? 'ETUS Durağı' : 'Edirne')}
                    />
                  ))}
                </Section>
              )}

              {!searching && hasQuery && results.length === 0 && lineMatches.length === 0 && (
                <View style={styles.empty}>
                  <Search size={24} color={colors.dim} />
                  <Text style={styles.emptyTitle}>Sonuç bulunamadı</Text>
                  <Text style={styles.emptySub}>Farklı bir isim veya hat kodu dene.</Text>
                </View>
              )}

              {!hasQuery && lineMatches.length === 0 && (
                <>
                  {(onUseMyLocation || onPickOnMap) && (
                    <View style={styles.quickRow}>
                      {onUseMyLocation && (
                        <Pressable
                          style={styles.quickCard}
                          onPress={() => {
                            close();
                            onUseMyLocation(target);
                          }}
                        >
                          <View style={styles.quickIcon}>
                            <Crosshair size={18} color={colors.text} />
                          </View>
                          <Text style={styles.quickTitle}>Konumum</Text>
                          <Text style={styles.quickSub}>
                            {target === 'from' ? 'Kalkışım' : 'Varışım'}
                          </Text>
                        </Pressable>
                      )}
                      {onPickOnMap && (
                        <Pressable
                          style={styles.quickCard}
                          onPress={() => {
                            close();
                            onPickOnMap(target);
                          }}
                        >
                          <View style={styles.quickIcon}>
                            <MapPin size={18} color={colors.text} />
                          </View>
                          <Text style={styles.quickTitle}>Haritadan Seç</Text>
                          <Text style={styles.quickSub}>Nokta seç</Text>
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
                            style={styles.chip}
                            onPress={() => pick(place)}
                          >
                            <Bookmark size={12} color={colors.dim} />
                            <Text style={styles.chipText} numberOfLines={1}>
                              {place.name}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </Section>
                  )}

                  {recentFiltered.length > 0 && (
                    <Section title="SON ARAMALAR">
                      <View style={styles.chipRow}>
                        {recentFiltered.slice(0, 6).map((place, idx) => (
                          <Pressable
                            key={`recent_${idx}_${place.name}`}
                            style={styles.chip}
                            onPress={() => pick(place)}
                          >
                            <History size={12} color={colors.dim} />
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
                          <View style={styles.rowIcon}>
                            <MapPin size={16} color={colors.muted} />
                          </View>
                        }
                        title={place.name}
                        subtitle={place.subtitle}
                      />
                    ))}
                  </Section>
                </>
              )}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function Section({ title, children }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={{ gap: 8 }}>{children}</View>
    </View>
  );
}

function Row({ onPress, icon, title, subtitle }) {
  return (
    <Pressable style={styles.row} onPress={onPress}>
      {icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <ChevronRight size={16} color={colors.dim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.58)' },
  kav: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'ios' ? 26 : 14
  },
  grabberBox: { alignItems: 'center', paddingTop: 9, paddingBottom: 4 },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 6,
    marginBottom: 12
  },
  eyebrow: { color: colors.dim, fontSize: 10, fontWeight: '700', letterSpacing: 0.7 },
  title: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 3 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  targetRow: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.05)',
    marginBottom: 10
  },
  targetBtn: {
    flex: 1,
    height: 38,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  targetBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)'
  },
  targetDot: { width: 8, height: 8, borderRadius: 4 },
  targetText: { color: colors.muted, fontSize: 12.5, fontWeight: '700' },
  targetTextActive: { color: colors.text },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(255,255,255,0.045)',
    paddingHorizontal: 15
  },
  inputWrapFocused: {
    borderColor: 'rgba(255,255,255,0.5)',
    backgroundColor: 'rgba(255,255,255,0.07)'
  },
  input: { flex: 1, color: colors.text, fontSize: 15.5, paddingVertical: 0 },
  scroll: { marginTop: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  statusText: { color: colors.muted, fontSize: 12.5 },
  section: { marginBottom: 14, gap: 8 },
  sectionTitle: { color: colors.dim, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  rowTitle: { color: colors.text, fontSize: 13.5, fontWeight: '600' },
  rowSub: { color: colors.muted, fontSize: 11, marginTop: 1 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    maxWidth: '100%'
  },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '600', maxWidth: 180 },
  lineBadgeLg: {
    width: 38,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  lineBadgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  quickRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  quickCard: {
    flex: 1,
    padding: 12,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.border
  },
  quickIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8
  },
  quickTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  quickSub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  empty: { alignItems: 'center', paddingVertical: 34, gap: 6 },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  emptySub: { color: colors.muted, fontSize: 12 }
});
