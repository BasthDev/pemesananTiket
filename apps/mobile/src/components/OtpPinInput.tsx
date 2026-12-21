import React, { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';

interface Props {
  length?: number;
  onChange: (code: string) => void;
  onComplete?: (code: string) => void;
}

export default function OtpPinInput({ length = 6, onChange, onComplete }: Props) {
  const [values, setValues] = useState<string[]>(Array(length).fill(''));
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const refs = useRef<(React.ComponentRef<typeof TextInput> | null)[]>([]);

  const notify = (next: string[]) => {
    const code = next.join('');
    onChange(code);
    if (code.length === length) onComplete?.(code);
  };

  const handleChange = (index: number, text: string) => {
    const digits = text.replace(/\D/g, '');
    const next = [...values];

    if (digits.length === 0) {
      next[index] = '';
    } else if (digits.length > 1) {
      for (let i = 0; index + i < length; i++) {
        next[index + i] = i < digits.length ? digits[i] : '';
      }
      const focusIdx = Math.min(index + digits.length, length - 1);
      setValues(next);
      notify(next);
      refs.current[focusIdx]?.focus();
      return;
    } else {
      next[index] = digits;
      if (index < length - 1) refs.current[index + 1]?.focus();
    }

    setValues(next);
    notify(next);
  };

  const handleKeyPress = (index: number, e: { nativeEvent: { key: string } }) => {
    if (e.nativeEvent.key === 'Backspace' && values[index] === '' && index > 0) {
      const next = [...values];
      next[index - 1] = '';
      setValues(next);
      notify(next);
      refs.current[index - 1]?.focus();
    }
  };

  return (
    <View style={styles.row}>
      {Array.from({ length }).map((_, i) => {
        const isFocused = focusedIndex === i;
        const hasDigit = Boolean(values[i]);
        return (
          <TextInput
            key={i}
            ref={(r) => {
              refs.current[i] = r;
            }}
            value={values[i]}
            onFocus={() => setFocusedIndex(i)}
            onBlur={() => setFocusedIndex((cur) => (cur === i ? -1 : cur))}
            onChangeText={(t) => handleChange(i, t)}
            onKeyPress={(e) => handleKeyPress(i, e)}
            keyboardType="number-pad"
            maxLength={length}
            textAlign="center"
            style={[
              styles.box,
              isFocused && styles.boxFocused,
              hasDigit && styles.boxFilled,
            ]}
            selectTextOnFocus
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  box: {
    flex: 1,
    maxWidth: 52,
    height: 58,
    borderWidth: 1.5,
    borderColor: Colors.borderLight,
    borderRadius: Radius.md,
    fontSize: FontSize.heading,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    backgroundColor: Colors.surfaceWhite,
  },
  boxFocused: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primarySoft,
  },
  boxFilled: {
    borderColor: Colors.primaryDark,
  },
});
