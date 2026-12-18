import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { CreditCard, ArrowLeftRight } from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { FARES, calculateFare, formatFare } from '../data/fares';
import { colors } from '../theme';

export default function FaresScreen() {
  const fares = Object.values(FARES);

  return (
    <View style={styles.root}>
      <ScreenHeader title="Tarife" subtitle="ETUS · EDİRNE" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.note}>
          Kent Kart ile tek biniş ücreti. Aktarmalarda ikinci biniş %50 indirimlidir.
        </Text>

        {fares.map((fare) => (
          <View key={fare.id} style={styles.card}>
            <View style={styles.iconWrap}>
              <CreditCard size={18} color={colors.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{fare.label}</Text>
              <Text style={styles.transfer}>
                Aktarma: {formatFare(calculateFare(fare.id, true))}
              </Text>
            </View>
            <Text style={styles.price}>{formatFare(fare.baseFare)}</Text>
          </View>
        ))}

        <View style={styles.infoCard}>
          <ArrowLeftRight size={16} color={colors.muted} />
          <Text style={styles.infoText}>
            Aktarma indirimi, ilk binişten sonra belirlenen süre içinde yapılan ikinci binişte
            uygulanır. Güncel tarife ETUS tarifesidir.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, gap: 10 },
  note: { color: colors.muted, fontSize: 12.5, lineHeight: 19, marginBottom: 4 },
  card: {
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
  label: { color: colors.text, fontSize: 14, fontWeight: '700' },
  transfer: { color: colors.muted, fontSize: 11.5, marginTop: 3 },
  price: { color: colors.text, fontSize: 18, fontWeight: '800' },
  infoCard: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginTop: 6
  },
  infoText: { flex: 1, color: colors.muted, fontSize: 11.5, lineHeight: 17 }
});
