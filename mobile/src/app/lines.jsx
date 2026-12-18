import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Search, ChevronRight, Bus } from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { etusLines, allStopsDB } from '../data/db';
import { getLineColor } from '../lib/lineColors';
import { colors } from '../theme';

const normalize = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');

const LINES = Object.values(etusLines).sort((a, b) => {
  const na = parseInt(a.code, 10) || 999;
  const nb = parseInt(b.code, 10) || 999;
  return na - nb || a.code.localeCompare(b.code, 'tr');
});

export default function LinesScreen() {
  const router = useRouter();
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

  return (
    <View style={styles.root}>
      <ScreenHeader title="Hatlar" subtitle={`${LINES.length} hat · 391 durak`} />
      <View style={styles.searchWrap}>
        <Search size={16} color={colors.muted} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="Hat kodu veya durak ara…"
          placeholderTextColor={colors.muted}
          autoCorrect={false}
        />
      </View>
      <ScrollView contentContainerStyle={styles.list}>
        {filtered.length === 0 ? (
          <View style={styles.empty}>
            <Bus size={26} color={colors.dim} />
            <Text style={styles.emptyText}>Uygun hat bulunamadı</Text>
          </View>
        ) : (
          filtered.map((line) => {
            const color = getLineColor(line.code, line.color);
            const first = line.directions?.[0];
            const stopCount = first?.stopIds?.length || 0;
            return (
              <Pressable
                key={line.code}
                style={styles.card}
                onPress={() => router.push(`/line/${line.code}`)}
              >
                <View style={[styles.badge, { backgroundColor: color }]}>
                  <Text style={styles.badgeText}>{line.code}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {first?.headSign || `Hat ${line.code}`}
                  </Text>
                  <Text style={styles.cardMeta}>
                    {stopCount} durak · {line.directions?.length || 1} yön
                  </Text>
                </View>
                <ChevronRight size={17} color={colors.dim} />
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 48,
    marginHorizontal: 14,
    paddingHorizontal: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  input: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 0 },
  list: { padding: 14, gap: 8 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  badge: { minWidth: 46, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  badgeText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  cardTitle: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  cardMeta: { color: colors.muted, fontSize: 11.5, marginTop: 3 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyText: { color: colors.muted, fontSize: 13 }
});
