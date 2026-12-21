import React, { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';

export interface PickerOption {
  id: string;
  label: string;
  sub?: string;
}

interface Props {
  visible: boolean;
  title: string;
  options: PickerOption[];
  selectedId?: string | null;
  onSelect: (option: PickerOption) => void;
  onClose: () => void;
  searchPlaceholder?: string;
  searchable?: boolean;
  /** 'sheet' = bottom sheet kecil (untuk sedikit opsi), 'screen' = full screen */
  presentation?: 'screen' | 'sheet';
}

export default function PickerModal({
  visible,
  title,
  options,
  selectedId,
  onSelect,
  onClose,
  searchPlaceholder = 'Cari',
  searchable = true,
  presentation = 'screen',
}: Props) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const isSheet = presentation === 'sheet';
  const [sheetMounted, setSheetMounted] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!isSheet) return;
    let anim: Animated.CompositeAnimation | null = null;
    if (visible) {
      const raf = requestAnimationFrame(() => {
        setSheetMounted(true);
        progress.setValue(0);
        anim = Animated.timing(progress, {
          toValue: 1,
          duration: 240,
          useNativeDriver: true,
        });
        anim.start();
      });
      return () => {
        cancelAnimationFrame(raf);
        anim?.stop();
      };
    }
    anim = Animated.timing(progress, {
      toValue: 0,
      duration: 180,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setSheetMounted(false);
    });
    return () => anim?.stop();
  }, [isSheet, visible, progress]);

  const scrimOpacity = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const sheetY = progress.interpolate({ inputRange: [0, 1], outputRange: [480, 0] });

  const close = () => {
    setQuery('');
    onClose();
  };

  const handleSelect = (option: PickerOption) => {
    onSelect(option);
    close();
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sub ?? '').toLowerCase().includes(q),
    );
  }, [options, query]);

  const renderRow = ({ item }: { item: PickerOption }) => {
    const active = item.id === selectedId;
    return (
      <Pressable
        onPress={() => handleSelect(item)}
        style={[styles.row, active && styles.rowActive]}
      >
        <View style={styles.rowText}>
          <Text style={styles.rowLabel} numberOfLines={1}>
            {item.label}
          </Text>
          {item.sub ? (
            <Text style={styles.rowSub} numberOfLines={1}>
              {item.sub}
            </Text>
          ) : null}
        </View>
        {active ? (
          <Ionicons name="checkmark-circle" size={22} color={Colors.primary} />
        ) : (
          <Ionicons name="ellipse-outline" size={22} color={Colors.borderCard} />
        )}
      </Pressable>
    );
  };

  if (presentation === 'sheet') {
    return (
      <Modal
        visible={sheetMounted}
        transparent
        animationType="none"
        onRequestClose={close}
        statusBarTranslucent
      >
        <View style={styles.sheetBg}>
          <Animated.View style={[styles.sheetScrim, { opacity: scrimOpacity }]}>
            <Pressable style={styles.sheetScrimFill} onPress={close} />
          </Animated.View>
          <Animated.View
            style={[styles.sheetCard, { transform: [{ translateY: sheetY }] }]}
          >
            <Pressable onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{title}</Text>
              <Pressable onPress={close} hitSlop={14} style={styles.headerBtn}>
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>
            <View style={styles.sheetList}>
              {filtered.map((item) => (
                <React.Fragment key={item.id}>{renderRow({ item })}</React.Fragment>
              ))}
              {filtered.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Text style={styles.emptyTitle}>Tidak ada hasil</Text>
                  <Text style={styles.emptySub}>Coba kata kunci pencarian lain</Text>
                </View>
              ) : null}
            </View>
            </Pressable>
          </Animated.View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={close}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
          <View style={styles.header}>
            <Pressable onPress={close} hitSlop={14} style={styles.headerBtn}>
              <Ionicons name="close" size={24} color={Colors.darkNavy} />
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {title}
            </Text>
            <View style={styles.headerBtn} />
          </View>

          {searchable ? (
            <View style={styles.searchBox}>
              <Ionicons name="search" size={18} color={Colors.textSecondary} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder={searchPlaceholder}
                placeholderTextColor={Colors.textSecondary}
                autoFocus
                returnKeyType="search"
              />
              {query.length > 0 ? (
                <Pressable onPress={() => setQuery('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={Colors.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            renderItem={renderRow}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Text style={styles.emptyTitle}>Tidak ada hasil</Text>
                <Text style={styles.emptySub}>Coba kata kunci pencarian lain</Text>
              </View>
            }
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  sheetBg: {
    flex: 1,
  },
  sheetScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.scrim,
  },
  sheetScrimFill: {
    flex: 1,
  },
  sheetCard: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.surfaceWhite,
    borderTopLeftRadius: Radius.xxl,
    borderTopRightRadius: Radius.xxl,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
    maxHeight: '60%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.borderLight,
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sheetTitle: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  sheetList: {
    maxHeight: 320,
  },
  screen: {
    flex: 1,
    backgroundColor: Colors.surfaceWhite,
    paddingHorizontal: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: 14,
    gap: 10,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: FontSize.lg,
    color: Colors.textPrimary,
    paddingVertical: 0,
  },
  listContent: {
    paddingBottom: 32,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: Radius.lg,
    gap: 12,
  },
  rowActive: {
    backgroundColor: Colors.primarySoft,
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  rowSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
    gap: 4,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: FontSize.md,
    lineHeight: 18,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
});
