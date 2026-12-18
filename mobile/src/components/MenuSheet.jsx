import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetScrollView
} from '@gorhom/bottom-sheet';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Radio,
  MapPin,
  Bus,
  CreditCard,
  Bookmark,
  Share2,
  ChevronRight,
  X
} from 'lucide-react-native';

import { colors } from '../theme';

const ITEMS = [
  { id: 'live', title: 'Otobüs Nerede?', desc: 'Canlı otobüs konumu ve kalan süre', icon: Radio, href: '/live' },
  { id: 'stoplive', title: 'Durakta Ne Var?', desc: 'Durağa yaklaşan tüm hatlar', icon: MapPin, href: '/stop-live' },
  { id: 'lines', title: 'Hatlar', desc: 'Tüm ETUS hatları', icon: Bus, href: '/lines' },
  { id: 'fares', title: 'Tarife', desc: 'Bilet ve abonman ücretleri', icon: CreditCard, href: '/fares' },
  { id: 'saved', title: 'Kaydedilenler', desc: 'Sık kullandığın yerler', icon: Bookmark, href: '/saved' },
  { id: 'share', title: 'Konum paylaş', desc: 'Varış noktasını linkle gönder', icon: Share2, href: '/share' }
];

export default function MenuSheet({ visible, onClose }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const sheetRef = useRef(null);
  const snapPoints = useMemo(() => ['66%'], []);

  useEffect(() => {
    if (visible) sheetRef.current?.present();
    else sheetRef.current?.dismiss();
  }, [visible]);

  const renderBackdrop = useCallback(
    (props) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
        opacity={0.55}
        pressBehavior="close"
      />
    ),
    []
  );

  const go = (href) => {
    onClose();
    router.push(href);
  };

  return (
    <BottomSheetModal
      ref={sheetRef}
      index={0}
      snapPoints={snapPoints}
      enablePanDownToClose
      enableDynamicSizing={false}
      backdropComponent={renderBackdrop}
      backgroundStyle={styles.sheetBg}
      handleIndicatorStyle={styles.handle}
      onDismiss={onClose}
    >
      <BottomSheetScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 18 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Menü</Text>
          <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={8}>
            <X size={18} color={colors.text} />
          </Pressable>
        </View>
        <View style={styles.list}>
          {ITEMS.map(({ id, title, desc, icon: Icon, href }) => (
            <Pressable key={id} style={styles.item} onPress={() => go(href)}>
              <View style={styles.iconWrap}>
                <Icon size={18} color={colors.text} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.itemTitle}>{title}</Text>
                <Text style={styles.itemDesc}>{desc}</Text>
              </View>
              <ChevronRight size={16} color={colors.dim} />
            </Pressable>
          ))}
        </View>
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  sheetBg: { backgroundColor: '#0D1017' },
  handle: { backgroundColor: 'rgba(255,255,255,0.22)', width: 40 },
  content: { paddingHorizontal: 14 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 2,
    paddingBottom: 10
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  list: { gap: 8 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  itemTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  itemDesc: { color: colors.muted, fontSize: 11.5, marginTop: 2 }
});
