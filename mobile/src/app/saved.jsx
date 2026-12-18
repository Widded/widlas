import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Bookmark, ChevronRight, Trash2 } from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

export default function SavedScreen() {
  const router = useRouter();
  const { savedPlaces, removeSaved, selectDestination } = useApp();

  return (
    <View style={styles.root}>
      <ScreenHeader title="Kaydedilenler" subtitle="SIK KULLANDIĞIN YERLER" />
      <ScrollView contentContainerStyle={styles.list}>
        {savedPlaces.length === 0 ? (
          <View style={styles.empty}>
            <Bookmark size={26} color={colors.dim} />
            <Text style={styles.emptyTitle}>Henüz kayıtlı yer yok</Text>
            <Text style={styles.emptySub}>
              Bir rota sonucunda hedefi kaydettiğinde burada görünür.
            </Text>
          </View>
        ) : (
          savedPlaces.map((place) => (
            <View key={place.id} style={styles.card}>
              <Pressable
                style={styles.main}
                onPress={() => {
                  selectDestination(place);
                  router.replace('/');
                }}
              >
                <View style={styles.iconWrap}>
                  <Bookmark size={16} color={colors.muted} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {place.name}
                  </Text>
                  <Text style={styles.sub}>Rota oluştur</Text>
                </View>
                <ChevronRight size={16} color={colors.dim} />
              </Pressable>
              <Pressable style={styles.deleteBtn} onPress={() => removeSaved(place.id)} hitSlop={8}>
                <Trash2 size={16} color={colors.muted} />
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  list: { padding: 14, gap: 8 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  name: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  deleteBtn: { padding: 14 },
  empty: { alignItems: 'center', paddingVertical: 50, gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  emptySub: { color: colors.muted, fontSize: 12, textAlign: 'center', paddingHorizontal: 30, lineHeight: 18 }
});
