import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bookmark, ChevronLeft, ChevronRight, Search, Trash2 } from 'lucide-react-native';

import { useApp } from '../state/AppContext';

const BG = '#0F1413';
const CARD = '#1B2120';
const INNER = '#222726';
const TEXT = '#E6ECE9';
const SUB = '#BCC9C6';
const MUTED = '#8C9D9D';
const MINT = '#5EEAD4';
const AMBER = '#E5A00D';

export default function SavedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { savedPlaces, removeSaved, selectDestination } = useApp();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          hitSlop={8}
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel="Geri"
        >
          <ChevronLeft size={20} color={TEXT} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.subtitle}>SIK KULLANDIĞIN YERLER</Text>
          <Text style={styles.title} numberOfLines={1}>
            Kaydedilenler
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.list,
          savedPlaces.length === 0 && styles.emptyContent
        ]}
        showsVerticalScrollIndicator={false}
      >
        {savedPlaces.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Bookmark size={25} color={AMBER} />
            </View>
            <Text style={styles.emptyTitle}>Henüz kayıtlı yer yok</Text>
            <Text style={styles.emptySub}>
              Bir rota sonucunda hedefi kaydettiğinde burada görünür.
            </Text>
            <Pressable
              onPress={() => router.replace({ pathname: '/', params: { search: 'to' } })}
              style={({ pressed }) => [styles.emptyBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Hedef ara"
            >
              <Search size={15} color={MINT} />
              <Text style={styles.emptyBtnText}>Hedef ara</Text>
            </Pressable>
          </View>
        ) : (
          savedPlaces.map((place) => (
            <View key={place.id} style={styles.card}>
              <Pressable
                style={({ pressed }) => [styles.main, pressed && styles.pressed]}
                onPress={() => {
                  selectDestination(place);
                  router.replace('/');
                }}
                accessibilityRole="button"
                accessibilityLabel={`${place.name}. Rota oluştur`}
              >
                <View style={styles.iconWrap}>
                  <Bookmark size={16} color={MINT} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {place.name}
                  </Text>
                  <Text style={styles.sub}>Rota oluştur</Text>
                </View>
                <ChevronRight size={18} color={MUTED} />
              </Pressable>
              <Pressable
                style={styles.deleteBtn}
                onPress={() => removeSaved(place.id)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${place.name} kaydını sil`}
              >
                <Trash2 size={16} color={MUTED} />
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  pressed: { opacity: 0.82 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: BG
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: CARD,
    alignItems: 'center',
    justifyContent: 'center'
  },
  subtitle: {
    color: MUTED,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7
  },
  title: { color: TEXT, fontSize: 21, fontWeight: '800', letterSpacing: -0.3, marginTop: 1 },
  list: { padding: 16, gap: 10 },
  emptyContent: { flexGrow: 1, justifyContent: 'center', paddingBottom: 56 },
  empty: { alignItems: 'center', paddingHorizontal: 12 },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: CARD,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16
  },
  emptyTitle: { color: TEXT, fontSize: 20, fontWeight: '800', letterSpacing: -0.2 },
  emptySub: {
    color: SUB,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 7,
    maxWidth: 250
  },
  emptyBtn: {
    marginTop: 18,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: CARD,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  emptyBtnText: { color: MINT, fontSize: 13, fontWeight: '700' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    backgroundColor: CARD
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: INNER,
    alignItems: 'center',
    justifyContent: 'center'
  },
  name: { color: TEXT, fontSize: 14.5, fontWeight: '700' },
  sub: { color: MUTED, fontSize: 12, marginTop: 2 },
  deleteBtn: { padding: 14 }
});
