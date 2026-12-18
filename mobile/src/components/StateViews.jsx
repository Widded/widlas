import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { WifiOff, AlertCircle, RefreshCw } from 'lucide-react-native';
import { colors, radius } from '../theme';

export function OfflineBanner({ text = 'Çevrimdışısın — canlı veriler güncellenmeyebilir.' }) {
  return (
    <View style={styles.offline}>
      <WifiOff size={13} color="#FBBF24" />
      <Text style={styles.offlineText}>{text}</Text>
    </View>
  );
}

export function ErrorState({ message = 'Bir şeyler ters gitti.', onRetry }) {
  return (
    <View style={styles.errorCard}>
      <View style={styles.errorIcon}>
        <AlertCircle size={20} color="#F87171" />
      </View>
      <Text style={styles.errorTitle}>{message}</Text>
      {onRetry ? (
        <Pressable style={styles.retryBtn} onPress={onRetry}>
          <RefreshCw size={14} color={colors.bg} />
          <Text style={styles.retryText}>Tekrar dene</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function SkeletonList({ count = 3 }) {
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 650,
          useNativeDriver: true
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 650,
          useNativeDriver: true
        })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View style={{ opacity: pulse, gap: 8 }}>
      {Array.from({ length: count }).map((_, idx) => (
        <View key={`sk_${idx}`} style={styles.skRow}>
          <View style={styles.skBadge} />
          <View style={{ flex: 1, gap: 6 }}>
            <View style={[styles.skLine, { width: '72%' }]} />
            <View style={[styles.skLine, { width: '42%', height: 9 }]} />
          </View>
          <View style={[styles.skLine, { width: 34 }]} />
        </View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.35)',
    backgroundColor: 'rgba(251, 191, 36, 0.1)'
  },
  offlineText: { flex: 1, color: '#FCD34D', fontSize: 11.5, fontWeight: '600' },
  errorCard: {
    alignItems: 'center',
    gap: 8,
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.03)',
    marginVertical: 8
  },
  errorIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(248,113,113,0.12)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  errorTitle: { color: colors.text, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.text,
    marginTop: 2
  },
  retryText: { color: colors.bg, fontSize: 12, fontWeight: '800' },
  skRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.03)'
  },
  skBadge: {
    width: 42,
    height: 32,
    borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.1)'
  },
  skLine: { height: 11, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.1)' }
});
