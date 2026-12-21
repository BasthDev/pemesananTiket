import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../lib/theme';

export interface Trip {
  id: string;
  route: string;
  carrier: string;
  depart: string;
  arrive: string;
  duration: string;
  price: string;
  tag?: string;
}

interface Props {
  trip: Trip;
  onBook?: (trip: Trip) => void;
}

export default function TripCard({ trip, onBook }: Props) {
  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.carrierIcon}>
          <Ionicons name="boat-outline" size={16} color={Colors.primary} />
        </View>
        <Text style={styles.carrier} numberOfLines={1}>
          {trip.carrier}
        </Text>
        {trip.tag ? (
          <View style={styles.tag}>
            <Text style={styles.tagText}>{trip.tag}</Text>
          </View>
        ) : null}
      </View>

      <Text style={styles.route} numberOfLines={1}>
        {trip.route}
      </Text>

      <View style={styles.scheduleRow}>
        <Ionicons name="time-outline" size={14} color={Colors.textSecondary} />
        <Text style={styles.schedule} numberOfLines={1}>
          {trip.depart} – {trip.arrive} • {trip.duration}
        </Text>
      </View>

      <View style={styles.footer}>
        <View>
          <Text style={styles.priceLabel}>Mulai dari</Text>
          <Text style={styles.price}>{trip.price}</Text>
        </View>
        <Pressable
          onPress={() => onBook?.(trip)}
          style={({ pressed }) => [styles.bookBtn, pressed && styles.bookBtnPressed]}
        >
          <Text style={styles.bookText}>Pesan</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
    shadowColor: Colors.textPrimary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  carrierIcon: {
    width: 28,
    height: 28,
    borderRadius: Radius.sm,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  carrier: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  tag: {
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  tagText: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  route: {
    fontSize: FontSize.title,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 8,
  },
  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 16,
  },
  schedule: {
    flex: 1,
    fontSize: FontSize.md,
    color: Colors.textSecondary,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  priceLabel: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  price: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  bookBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  bookBtnPressed: {
    opacity: 0.85,
  },
  bookText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
  },
});
