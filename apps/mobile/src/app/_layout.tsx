import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { MD3LightTheme, PaperProvider } from 'react-native-paper';
import { AuthProvider } from '../lib/auth';
import { HeaderProvider } from '../lib/header';
import PersistentHeader from '../components/PersistentHeader';
import PopupHost from '../components/Popup';
import { Colors } from '../lib/theme';

const paperTheme = {
  ...MD3LightTheme,
  roundness: 12,
  colors: {
    ...MD3LightTheme.colors,
    primary: Colors.primary,
    onPrimary: Colors.surfaceWhite,
    surface: Colors.surfaceWhite,
    onSurface: Colors.darkNavy,
    outline: Colors.borderLight,
  },
};

export default function RootLayout() {
  // Tinggi header diukur via onLayout — dipakai untuk overlap card konten
  // (marginTop negatif) HANYA saat header benar-benar dirender. Layar tanpa
  // header (mis. auth) tidak boleh ketarik ke atas.
  const [headerHeight, setHeaderHeight] = useState(0);
  const overlap = headerHeight > 0 ? -40 : 0;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <PaperProvider theme={paperTheme}>
        <AuthProvider>
          <HeaderProvider>
            <StatusBar style="dark" />
            <View style={styles.root}>
              {/* zIndex tinggi: stackWrap overlap ke atas via marginTop
                  negatif — header harus tetap render di atasnya. */}
              <View
                style={styles.headerWrap}
                onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
              >
                <PersistentHeader />
              </View>
              <View style={[styles.stackWrap, { marginTop: overlap }]}>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    animation: 'slide_from_right',
                    contentStyle: { backgroundColor: Colors.backgroundLight },
                  }}
                >
                  <Stack.Screen name="(main)" />
                  <Stack.Screen name="auth" />
                  <Stack.Screen name="verify-otp" />
                  <Stack.Screen name="profile" />
                  <Stack.Screen name="change-password" />
                  <Stack.Screen name="promo/index" />
                  <Stack.Screen name="promo/[id]" />
                  <Stack.Screen name="booking/[id]" />
                  <Stack.Screen name="payment/[id]" />
                  <Stack.Screen name="info/[slug]" />
                  <Stack.Screen name="destinasi" />
                  <Stack.Screen name="armada" />
                </Stack>
              </View>
            </View>
            <PopupHost />
          </HeaderProvider>
        </AuthProvider>
      </PaperProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    // Background di balik sudut rounded GradientHeader — harus mendekati
    // awal bgGradient layar (#FFFFFF → #F5F6FC) supaya lekukan header
    // menyatu, bukan tampil sebagai card putih terpisah.
    backgroundColor: Colors.onDarkBorder,
  },
  headerWrap: {
    zIndex: 100,
    elevation: 100,
  },
  stackWrap: {
    flex: 1,
    // backgroundColor: Colors.backgroundLight,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
  },
});
