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
import { ChevronRight, History, Search, X } from 'lucide-react-native';

const BG = '#0F1413';
const INNER = '#222726';
const TEXT = '#E6ECE9';
const SUB = '#BCC9C6';
const MUTED = '#8C9D9D';
const MINT = '#5EEAD4';
const MINT_INK = '#0B100F';
const DIVIDER = 'rgba(255,255,255,0.055)';

export default function RecentSheet({ visible, onClose, places = [], onSelect, onClear }) {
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
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Kapat" />

      <View style={styles.wrap} pointerEvents="box-none">
        <View
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) }]}
          accessibilityViewIsModal
        >
          <View style={styles.grabberBox}>
            <View style={styles.grabber} />
          </View>

          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>
                Son aramalar
              </Text>
              <Text style={styles.subtitle}>
                {places.length > 0 ? `${places.length} kayıtlı hedef` : 'Henüz kayıt yok'}
              </Text>
            </View>
            {places.length > 0 ? (
              <Pressable
                onPress={() => onClear?.()}
                hitSlop={8}
                style={({ pressed }) => [styles.clearBtn, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Son aramaları temizle"
              >
                <Text style={styles.clearText}>Temizle</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={onClose}
              hitSlop={6}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Kapat"
            >
              <X size={18} color={TEXT} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {places.length === 0 ? (
              <View style={styles.empty}>
                <View style={styles.emptyIcon}>
                  <History size={24} color={MINT} />
                </View>
                <Text style={styles.emptyTitle}>Henüz arama geçmişin yok</Text>
                <Text style={styles.emptySub}>
                  Bir rota aradığında hedefler burada birikir; tek dokunuşla yeniden
                  planlayabilirsin.
                </Text>
                <Pressable
                  onPress={onClose}
                  style={({ pressed }) => [styles.emptyBtn, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Yeni rota ara"
                >
                  <Search size={15} color={MINT_INK} />
                  <Text style={styles.emptyBtnText}>Yeni rota ara</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.list}>
                {places.map((place, idx) => (
                  <Pressable
                    key={`recent_${idx}_${place.name}`}
                    style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                    onPress={() => pick(place)}
                    accessibilityRole="button"
                    accessibilityLabel={`${place.name}. Tekrar rota oluştur`}
                  >
                    <View style={styles.rowIcon}>
                      <History size={18} color={MINT} />
                    </View>
                    <View style={styles.rowMain}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {place.name}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {place.detail || place.subtitle || 'Edirne'}
                      </Text>
                    </View>
                    <ChevronRight size={18} color={MUTED} />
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
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)'
  },
  pressed: { opacity: 0.82 },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '60%',
    backgroundColor: BG,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 16
  },
  grabberBox: { alignItems: 'center', paddingTop: 10, paddingBottom: 12 },
  grabber: { width: 38, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.16)' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6
  },
  title: { color: TEXT, fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  subtitle: { color: MUTED, fontSize: 12.5, fontWeight: '500', marginTop: 2 },
  clearBtn: { paddingHorizontal: 6, paddingVertical: 8 },
  clearText: { color: MINT, fontSize: 12.5, fontWeight: '700' },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  scroll: { flexShrink: 1 },
  scrollContent: { paddingBottom: 8 },
  list: {},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: DIVIDER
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
  rowMain: { flex: 1, minWidth: 0 },
  rowTitle: { color: TEXT, fontSize: 15, fontWeight: '700', lineHeight: 19 },
  rowSub: { color: SUB, fontSize: 12.5, fontWeight: '500', marginTop: 2 },
  empty: { alignItems: 'center', paddingTop: 28, paddingBottom: 28, paddingHorizontal: 8 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: INNER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  emptyTitle: { color: TEXT, fontSize: 16.5, fontWeight: '800' },
  emptySub: {
    color: MUTED,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 280
  },
  emptyBtn: {
    marginTop: 18,
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: MINT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  emptyBtnText: { color: MINT_INK, fontSize: 12.5, fontWeight: '800' }
});
