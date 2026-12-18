import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { colors } from '../theme';

export default function ScreenHeader({ title, subtitle, right, onBack }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 8 }]}>
      <Pressable
        style={styles.backBtn}
        hitSlop={8}
        onPress={onBack || (() => (router.canGoBack() ? router.back() : router.replace('/')))}
      >
        <ChevronLeft size={20} color={colors.text} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 10,
    backgroundColor: colors.bg
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  subtitle: { color: colors.dim, fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  title: { color: colors.text, fontSize: 19, fontWeight: '800', marginTop: 1 }
});
