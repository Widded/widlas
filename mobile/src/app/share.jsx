import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Bookmark, MapPin, Share2, Copy, Search } from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import SearchSheet from '../components/SearchSheet';
import { buildShareUrl } from '../lib/shareLink';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const PUBLIC_BASE =
  process.env.EXPO_PUBLIC_PUBLIC_ORIGIN || process.env.EXPO_PUBLIC_API_ORIGIN || '';

export default function ShareScreen() {
  const { toLocation, savedPlaces, recentPlaces, liveLocation, showToast } = useApp();
  const [target, setTarget] = useState(toLocation?.lat ? toLocation : null);
  const [searchOpen, setSearchOpen] = useState(false);

  const url = useMemo(() => {
    if (!target?.lat || !PUBLIC_BASE) return null;
    try {
      return buildShareUrl(target, PUBLIC_BASE);
    } catch {
      return null;
    }
  }, [target]);

  const shareText = () =>
    target
      ? `${target.name || 'Konum'} — buradan bana gel:${url ? ` ${url}` : ''}`
      : '';

  const handleShare = async () => {
    if (!target) {
      showToast('Paylaşmak için bir hedef seç.');
      return;
    }
    try {
      await Share.share({
        title: 'ETUS Rehberi',
        message: shareText(),
        url: url || undefined
      });
    } catch {
      // kullanıcı paylaşımı iptal etti
    }
  };

  const handleCopy = async () => {
    if (!url) {
      showToast('Paylaşım adresi tanımlı değil (EXPO_PUBLIC_PUBLIC_ORIGIN).');
      return;
    }
    await Clipboard.setStringAsync(url);
    showToast('Bağlantı kopyalandı.');
  };

  const quickPlaces = [...recentPlaces, ...savedPlaces]
    .filter((p, idx, arr) => arr.findIndex((x) => x.name === p.name) === idx)
    .slice(0, 6);

  return (
    <View style={styles.root}>
      <ScreenHeader title="Konum paylaş" subtitle="VARIŞ NOKTASINI GÖNDER" />
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable style={styles.pickCard} onPress={() => setSearchOpen(true)}>
          <View style={styles.iconWrap}>
            <MapPin size={17} color={colors.muted} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.pickLabel}>Hedef</Text>
            <Text style={styles.pickValue} numberOfLines={1}>
              {target?.name || 'Hedef seçmek için dokun'}
            </Text>
          </View>
          <Search size={16} color={colors.dim} />
        </Pressable>

        {quickPlaces.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>HIZLI SEÇİM</Text>
            <View style={styles.chipRow}>
              {quickPlaces.map((place, idx) => (
                <Pressable
                  key={`${idx}_${place.name}`}
                  style={[styles.chip, target?.name === place.name && styles.chipActive]}
                  onPress={() => setTarget(place)}
                >
                  {place.id ? (
                    <Bookmark size={12} color={colors.dim} />
                  ) : (
                    <MapPin size={12} color={colors.dim} />
                  )}
                  <Text style={styles.chipText} numberOfLines={1}>
                    {place.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        <View style={styles.infoCard}>
          <Share2 size={16} color={colors.muted} />
          <Text style={styles.infoText}>
            Gönderdiğin link yalnızca hedefi taşır. Açan kişi kendi konumundan sana rota
            oluşturur.
          </Text>
        </View>

        <Pressable
          style={[styles.primaryBtn, !target && { opacity: 0.45 }]}
          onPress={handleShare}
        >
          <Share2 size={17} color={colors.bg} />
          <Text style={styles.primaryText}>Paylaş</Text>
        </Pressable>

        <Pressable style={styles.secondaryBtn} onPress={handleCopy}>
          <Copy size={16} color={colors.text} />
          <Text style={styles.secondaryText}>Bağlantıyı kopyala</Text>
        </Pressable>

        {url && (
          <Text style={styles.url} selectable>
            {url}
          </Text>
        )}
      </ScrollView>

      <SearchSheet
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        initialTarget="to"
        canClose
        onSelect={(place) => setTarget(place)}
        onSelectLine={(line) => {
          setSearchOpen(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, gap: 12 },
  pickCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  pickLabel: { color: colors.dim, fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  pickValue: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 2 },
  section: { gap: 8 },
  sectionTitle: { color: colors.dim, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    maxWidth: '100%'
  },
  chipActive: { borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(255,255,255,0.1)' },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '600', maxWidth: 180 },
  infoCard: {
    flexDirection: 'row',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  infoText: { flex: 1, color: colors.muted, fontSize: 11.5, lineHeight: 17 },
  primaryBtn: {
    height: 50,
    borderRadius: 15,
    backgroundColor: colors.text,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  primaryText: { color: colors.bg, fontSize: 14, fontWeight: '800' },
  secondaryBtn: {
    height: 48,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  secondaryText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  url: { color: colors.dim, fontSize: 11, textAlign: 'center', paddingHorizontal: 6 }
});
