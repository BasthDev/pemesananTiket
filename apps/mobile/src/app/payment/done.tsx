import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, FontWeight } from '../../lib/theme';
import { SketchSpinner } from '../../components/app-ui';

// Halaman tujuan deep-link setelah user selesai bayar di Snap.
// Status booking diproses via webhook; polling di payment/[id] yang
// menavigasikan ke detail tiket. Halaman ini hanya fallback bila
// deep link sampai saat payment screen tidak sedang polling.
export default function PaymentDoneScreen() {
  useEffect(() => {
    const t = setTimeout(() => router.replace('/(main)/riwayat'), 1200);
    return () => clearTimeout(t);
  }, []);

  return (
    <View style={styles.center}>
      <SketchSpinner size={36} color={Colors.primary} />
      <Text style={styles.text}>Memproses pembayaran…</Text>
      <Ionicons name="card-outline" size={28} color={Colors.textSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.backgroundLight,
    gap: 12,
    padding: 20,
  },
  text: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
});
