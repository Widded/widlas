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
import { ChevronRight, History, MapPin, Search, X } from 'lucide-react-native';

import { colors } from '../theme';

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
            <View style={styles.headerIcon}>
              <History size={19} color="#FCD34D" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                Son aramalar
              </Text>
              <Text style={styles.subtitle}>
                {places.length > 0 ? `${places.length} kayıtlı hedef` : 'Henüz kayıt yok'}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={6}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Kapat"
            >
              <X size={19} color={colors.text} />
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
                  <History size={24} color="#FCD34D" />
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
                  <Search size={15} color={colors.bg} />
                  <Text style={styles.emptyBtnText}>Yeni rota ara</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionTitle}>SON HEDEFLER</Text>
                  <View style={styles.countPill}>
                    <Text style={styles.countText}>{places.length}</Text>
                  </View>
                </View>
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
                        <MapPin size={18} color="#FCA5A5" />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.rowTitle} numberOfLines={2}>
                          {place.name}
                        </Text>
                        <Text style={styles.rowSub}>Tekrar rota oluştur</Text>
                      </View>
                      <View style={styles.rowChevron}>
                        <ChevronRight size={17} color={colors.muted} />
                      </View>
                    </Pressable>
                  ))}
                </View>
              </>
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
    backgroundColor: 'rgba(0,0,0,0.6)'
  },
  pressed: { opacity: 0.82 },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '78%',
    backgroundColor: '#0D1017',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 16
  },
  grabberBox: { alignItems: 'center', paddingTop: 9, paddingBottom: 6 },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 14 },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: 'rgba(251,191,36,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.2)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  title: { color: colors.text, fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  subtitle: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center'
  },
  scroll: { flexShrink: 1 },
  scrollContent: { paddingBottom: 6 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 8
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8
  },
  countPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(251,191,36,0.12)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  countText: { color: '#FCD34D', fontSize: 10.5, fontWeight: '800' },
  list: { gap: 8, paddingBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 66,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.085)',
    borderColor: 'rgba(255,255,255,0.14)'
  },
  rowIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: 'rgba(248,113,113,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '700', lineHeight: 19 },
  rowSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  rowChevron: {
    width: 32,
    height: 32,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  empty: { alignItems: 'center', paddingTop: 22, paddingBottom: 28, paddingHorizontal: 8 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 19,
    backgroundColor: 'rgba(251,191,36,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  emptyTitle: { color: colors.text, fontSize: 16.5, fontWeight: '800' },
  emptySub: {
    color: colors.muted,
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
    backgroundColor: colors.text,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  emptyBtnText: { color: colors.bg, fontSize: 12.5, fontWeight: '800' }
});
