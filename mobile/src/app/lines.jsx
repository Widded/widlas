import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Bus,
  ChevronLeft,
  ChevronRight,
  Map as MapIcon,
  Search,
  X
} from 'lucide-react-native';

import { etusLines, allStopsDB } from '../data/db';
import { getLineColor, getLineInk } from '../lib/lineColors';

const BG = '#070D0B';
const CARD = '#101817';
const CARD_BORDER = 'rgba(255,255,255,0.065)';
const DIVIDER = 'rgba(255,255,255,0.055)';
const TEXT = '#F4F8F6';
const MINT_BRIGHT = '#5EEAD4';
const MUTED = '#93A39D';

const normalize = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const LINES = Object.values(etusLines).sort((a, b) => {
  const na = parseInt(a.code, 10) || 999;
  const nb = parseInt(b.code, 10) || 999;
  return na - nb || a.code.localeCompare(b.code, 'tr');
});

const TOTAL_STOPS = Object.keys(allStopsDB).length;

const routeTitleOf = (line) => {
  const headSign = line.directions?.[0]?.headSign || '';
  const parts = String(headSign)
    .split(' - ')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts.join(' → ') : `Hat ${line.code}`;
};

export default function LinesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return LINES;
    return LINES.filter((line) => {
      if (normalize(line.code).includes(q)) return true;
      if ((line.directions || []).some((d) => normalize(d.headSign).includes(q))) return true;
      return (line.directions || []).some((d) =>
        (d.stopIds || []).some((id) => normalize(allStopsDB[id]?.name).includes(q))
      );
    });
  }, [query]);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View style={styles.root}>
      <View style={[styles.breadcrumbWrap, { paddingTop: insets.top + 8 }]}>
        <Text style={styles.breadcrumb}>Nerede? Hatlar</Text>
      </View>

      <View style={styles.topbar}>
        <Pressable
          onPress={goBack}
          style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Geri"
        >
          <ChevronLeft size={22} color={TEXT} />
        </Pressable>
        <Pressable
          onPress={goBack}
          style={({ pressed }) => [styles.haritaBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Haritaya dön"
        >
          <MapIcon size={15} color={MINT_BRIGHT} />
          <Text style={styles.haritaBtnText}>Harita</Text>
        </Pressable>
      </View>

      <View style={styles.heading}>
        <Text style={styles.title}>Hatlar</Text>
        <Text style={styles.subtitle}>
          {LINES.length} hat · {TOTAL_STOPS} durak
        </Text>
      </View>

      <View style={styles.search}>
        <Search size={17} color={MUTED} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="Hat kodu veya durak ara..."
          placeholderTextColor={MUTED}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel="Hat kodu veya durak ara"
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => setQuery('')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Aramayı temizle"
          >
            <X size={15} color={MUTED} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>TÜM HATLAR</Text>
        <Text style={styles.sectionCount}>{filtered.length} hat</Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 28 }]}
      >
        {filtered.length === 0 ? (
          <View style={styles.empty}>
            <Bus size={24} color={MUTED} />
            <Text style={styles.emptyTitle}>Uygun hat bulunamadı</Text>
            <Text style={styles.emptySub}>Farklı bir hat kodu veya durak adı dene.</Text>
          </View>
        ) : (
          <View style={styles.card}>
            {filtered.map((line, idx) => {
              const dir = line.directions?.[0];
              const stopCount = dir?.stopIds?.length || 0;
              const dirCount = line.directions?.length || 1;
              const title = routeTitleOf(line);
              const color = getLineColor(line.code, line.color);
              return (
                <Pressable
                  key={line.code}
                  style={({ pressed }) => [
                    styles.row,
                    idx > 0 && styles.rowDivider,
                    pressed && styles.rowPressed
                  ]}
                  onPress={() => router.push(`/line/${line.code}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`${line.code} hattı, ${title}`}
                >
                  <View style={[styles.badge, { backgroundColor: color }]}>
                    <Text style={[styles.badgeText, { color: getLineInk(color) }]}>
                      {line.code}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.cardTitle} numberOfLines={1}>
                      {title}
                    </Text>
                    <Text style={styles.cardMeta}>
                      {stopCount} durak · {dirCount} yön
                    </Text>
                  </View>
                  <ChevronRight size={16} color={MUTED} />
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  pressed: { opacity: 0.82 },

  breadcrumbWrap: { paddingHorizontal: 18 },
  breadcrumb: { color: MUTED, fontSize: 13, fontWeight: '600' },

  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 10
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  haritaBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.075)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0
  },
  haritaBtnText: { color: TEXT, fontSize: 12.5, fontWeight: '700' },

  heading: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 },
  title: { color: TEXT, fontSize: 28, fontWeight: '800', letterSpacing: -0.8, lineHeight: 32 },
  subtitle: { color: MUTED, fontSize: 13.5, fontWeight: '500', marginTop: 5 },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    height: 54,
    marginHorizontal: 16,
    marginBottom: 16,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    backgroundColor: '#0F1514'
  },
  input: { flex: 1, color: TEXT, fontSize: 14.5, paddingVertical: 0 },

  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 18,
    marginBottom: 10
  },
  sectionTitle: { color: MUTED, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
  sectionCount: { color: MUTED, fontSize: 12, fontWeight: '600' },

  list: { paddingHorizontal: 16 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD,
    overflow: 'hidden'
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: DIVIDER },
  rowPressed: { backgroundColor: 'rgba(255,255,255,0.035)' },
  badge: {
    minWidth: 54,
    height: 34,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeText: { fontSize: 13.5, fontWeight: '800', letterSpacing: 0.1 },
  cardTitle: { color: TEXT, fontSize: 15.5, fontWeight: '800', lineHeight: 20, letterSpacing: -0.1 },
  cardMeta: { color: MUTED, fontSize: 12, fontWeight: '500', marginTop: 3 },

  empty: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 32,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    backgroundColor: CARD
  },
  emptyTitle: { color: TEXT, fontSize: 15, fontWeight: '800' },
  emptySub: { color: MUTED, fontSize: 12.5, textAlign: 'center' }
});
