import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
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
  History,
  ChevronRight,
  Crosshair,
  ArrowLeftRight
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

  const [target, setTarget] = useState(initialTarget);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (visible) {
      setTarget(initialTarget);
      setQuery('');
      setResults([]);
      setSearching(false);
    }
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

  const recentFiltered = recentPlaces.filter(
    (place) => !savedPlaces.some((saved) => saved.name === place.name)
  );

  const pick = (place) => {
    onSelect?.(place, target);
    if (canClose) onClose();
  };

  const pickLine = (line) => {
    onSelectLine?.(line);
    if (canClose) onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.eyebrow}>{target === 'from' ? 'KALKIŞ' : 'VARIŞ'}</Text>
              <Text style={styles.title}>{target === 'from' ? 'Nereden?' : 'Nereye?'}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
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
              <Text style={[styles.targetText, target === 'to' && styles.targetTextActive]}>
                Nereye
              </Text>
            </Pressable>
          </View>

          <View style={styles.inputWrap}>
            <Search size={16} color={colors.muted} />
            <TextInput
              style={styles.input}
              value={query}
              onChangeText={setQuery}
              placeholder={
                target === 'from' ? 'Kalkış noktası ara' : 'Durak, yer veya hat ara'
              }
              placeholderTextColor={colors.muted}
              autoFocus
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
            contentContainerStyle={{ paddingBottom: 8 }}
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
                          if (canClose) onClose();
                          onUseMyLocation(target);
                        }}
                      >
                        <View style={styles.rowIcon}>
                          <Crosshair size={17} color={colors.muted} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.quickTitle}>Konumum</Text>
                          <Text style={styles.quickSub}>
                            {target === 'from' ? 'Kalkışı konumum yap' : 'Varışı konumum yap'}
                          </Text>
                        </View>
                      </Pressable>
                    )}
                    {onPickOnMap && (
                      <Pressable
                        style={styles.quickCard}
                        onPress={() => {
                          if (canClose) onClose();
                          onPickOnMap(target);
                        }}
                      >
                        <View style={styles.rowIcon}>
                          <MapPin size={17} color={colors.muted} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.quickTitle}>Haritadan Seç</Text>
                          <Text style={styles.quickSub}>Haritada nokta seç</Text>
                        </View>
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
        </View>
      </KeyboardAvoidingView>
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
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '88%',
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'ios' ? 28 : 16
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  eyebrow: { color: colors.dim, fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  title: { color: colors.text, fontSize: 21, fontWeight: '800', marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  targetRow: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.05)',
    marginBottom: 10
  },
  targetBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center'
  },
  targetBtnActive: { backgroundColor: 'rgba(255,255,255,0.12)' },
  targetText: { color: colors.muted, fontSize: 12.5, fontWeight: '600' },
  targetTextActive: { color: colors.text },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    paddingHorizontal: 14
  },
  input: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 0 },
  scroll: { marginTop: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  statusText: { color: colors.muted, fontSize: 12.5 },
  section: { marginBottom: 14, gap: 8 },
  sectionTitle: { color: colors.dim, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  rowTitle: { color: colors.text, fontSize: 13, fontWeight: '600' },
  rowSub: { color: colors.muted, fontSize: 11, marginTop: 1 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    maxWidth: '100%'
  },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '600', maxWidth: 180 },
  lineBadgeLg: {
    width: 36,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center'
  },
  lineBadgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  quickRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  quickCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.border
  },
  quickTitle: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
  quickSub: { color: colors.muted, fontSize: 10.5, marginTop: 1 },
  empty: { alignItems: 'center', paddingVertical: 34, gap: 6 },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  emptySub: { color: colors.muted, fontSize: 12 }
});
