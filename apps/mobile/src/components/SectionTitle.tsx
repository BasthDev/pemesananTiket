import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { Colors, FontSize, FontWeight } from '../lib/theme';

export default function SectionTitle({ children }: { children: string }) {
  return <Text style={styles.title}>{children}</Text>;
}

const styles = StyleSheet.create({
  title: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 8,
  },
});
