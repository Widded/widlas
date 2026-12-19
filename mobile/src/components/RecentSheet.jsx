import React, { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheetModal, BottomSheetScrollView } from '@expo/ui/community/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, History, MapPin, X } from 'lucide-react-native';

import { colors, radius } from '../theme';

export default function RecentSheet({ visible, onClose, places = [], onSelect }) {
  const insets = useSafeAreaInsets();
  const sheetRef = useRef(null);
  const presentedRef = useRef(false);
  const pendingActionRef = useRef(null);
  const snapPoints = useMemo(() => (places.length ? ['62%', '88%'] : ['38%']), [places.length]);

  useEffect(() => {
    if (visible) {
      pendingActionRef.current = null;
      presentedRef.current = true;
      sheetRef.current?.present();
    } else if (presentedRef.current) {
      presentedRef.current = false;
      sheetRef.current?.dismiss();
    }
  }, [visible]);

  const handleDismiss = () => {
    presentedRef.current = false;
    onClose?.();
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    if (action) action();
  };

  const pick = (place) => {
    pendingActionRef.current = () => onSelect?.(place);
    onClose?.();
  };

  return (
    <BottomSheetModal
      ref={sheetRef}
      index={0}
      snapPoints={snapPoints}
      enablePanDownToClose
      backgroundStyle={styles.sheetBg}
      onDismiss={handleDismiss}
    >
      <BottomSheetScrollView
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
      >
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
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  sheetBg: { backgroundColor: '#0D1017' },
  content: { paddingHorizontal: 16, paddingTop: 2 },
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
  list: { gap: 8 },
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
