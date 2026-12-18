import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Radio,
  MapPin,
  Bus,
  CreditCard,
  Bookmark,
  Share2,
  ChevronRight
} from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { colors } from '../theme';

const ITEMS = [
  { id: 'live', title: 'Otobüs Nerede?', desc: 'Canlı otobüs konumu ve kalan süre', icon: Radio, href: '/live' },
  { id: 'stoplive', title: 'Durakta Ne Var?', desc: 'Durağa yaklaşan tüm hatlar', icon: MapPin, href: '/stop-live' },
  { id: 'lines', title: 'Hatlar', desc: 'Tüm ETUS hatları', icon: Bus, href: '/lines' },
  { id: 'fares', title: 'Tarife', desc: 'Bilet ve abonman ücretleri', icon: CreditCard, href: '/fares' },
  { id: 'saved', title: 'Kaydedilenler', desc: 'Sık kullandığın yerler', icon: Bookmark, href: '/saved' },
  { id: 'share', title: 'Konum paylaş', desc: 'Varış noktasını linkle gönder', icon: Share2, href: '/share' }
];

export default function MenuScreen() {
  const router = useRouter();

  return (
    <View style={styles.root}>
      <ScreenHeader title="Menü" subtitle="ETUS · EDİRNE" />
      <ScrollView contentContainerStyle={styles.grid}>
        {ITEMS.map(({ id, title, desc, icon: Icon, href }) => (
          <Pressable key={id} style={styles.card} onPress={() => router.push(href)}>
            <View style={styles.iconWrap}>
              <Icon size={18} color={colors.text} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.desc}>{desc}</Text>
            </View>
            <ChevronRight size={16} color={colors.dim} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  grid: { padding: 14, gap: 8, flexDirection: 'row', flexWrap: 'wrap' },
  card: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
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
  title: { color: colors.text, fontSize: 14, fontWeight: '700' },
  desc: { color: colors.muted, fontSize: 11.5, marginTop: 2 }
});
