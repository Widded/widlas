import React, { useEffect } from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, History, MapPin, X } from 'lucide-react-native';

import { colors, radius } from '../theme';

export default function RecentSheet({ visible, onClose, places = [], onSelect }) {
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!visible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose?.();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  if (!visible) return null;

  const pick = (place) => {
    onClose?.();
    onSelect?.(place);
  };

  return (
    <View style={styles.root}>
      <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onClose} />

      <View style={styles.wrap} pointerEvents="box-none">
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.grabberBox}>
            <View style={styles.grabber} />
          </View>

          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <History size={18} color={colors.text} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>Son aramalar</Text>
              <Text style={styles.subtitle}>Son gittiğin yerler</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <X size={18} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
            {places.length === 0 ? (
              <View style={styles.empty}>
                <History size={22} color={colors.dim} />
                <Text style={styles.emptyTitle}>Henüz son arama yok</Text>
                <Text style={styles.emptySub}>Bir rota aradığında burada listelenir.</Text>
              </View>
            ) : (
              <View style={styles.list}>
                {places.map((place, idx) => (
                  <Pressable
                    key={`recent_${idx}_${place.name}`}
                    style={styles.row}
                    onPress={() => pick(place)}
                  >
                    <View style={styles.rowIcon}>
                      <MapPin size={16} color={colors.muted} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {place.name}
                      </Text>
                      <Text style={styles.rowSub}>Tekrar rota oluştur</Text>
                    </View>
                    <ChevronRight size={16} color={colors.dim} />
                  </Pressable>
                ))}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </View>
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
  backdrop: { backgroundColor: 'rgba(0,0,0,0.58)' },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '72%',
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 16
  },
  grabberBox: { alignItems: 'center', paddingTop: 9, paddingBottom: 8 },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  title: { color: colors.text, fontSize: 19, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 11.5, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  scroll: { flexShrink: 1 },
  list: { gap: 8, paddingBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: radius.md,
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
  empty: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  emptySub: { color: colors.muted, fontSize: 12 }
});
