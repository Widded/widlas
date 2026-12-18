import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppProvider, useApp } from '../state/AppContext';
import { colors } from '../theme';

SplashScreen.setOptions({ duration: 350, fade: true });

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <AppProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
            animation: 'slide_from_right'
          }}
        />
        <GlobalToast />
      </AppProvider>
    </SafeAreaProvider>
  );
}

function GlobalToast() {
  const { toast } = useApp();
  const insets = useSafeAreaInsets();
  if (!toast) return null;

  return (
    <View pointerEvents="none" style={[styles.toastWrap, { top: insets.top + 64 }]}>
      <View style={styles.toast}>
        <Text style={styles.toastText}>{toast}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  toastWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 1000,
    elevation: 20
  },
  toast: {
    maxWidth: '94%',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(17, 21, 27, 0.97)',
    borderWidth: 1,
    borderColor: colors.border
  },
  toastText: { color: colors.text, fontSize: 12.5, fontWeight: '600', textAlign: 'center' }
});
