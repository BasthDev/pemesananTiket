import React, { useState } from 'react';
import { StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native';
import { Image, type ImageProps } from 'expo-image';

interface Props extends Omit<ImageProps, 'source' | 'style' | 'placeholder'> {
  uri: string | null | undefined;
  placeholder?: React.ReactNode;
  style?: StyleProp<ImageStyle>;
}

export default function FadeImage({ uri, placeholder, style, ...rest }: Props) {
  const [loaded, setLoaded] = useState(false);

  if (!uri) {
    return placeholder ? <>{placeholder}</> : null;
  }

  return (
    <View style={style}>
      {!loaded && placeholder ? (
        <View style={[StyleSheet.absoluteFill, { zIndex: 1 }]}>{placeholder}</View>
      ) : null}
      <Image
        {...rest}
        source={{ uri }}
        style={style}
        cachePolicy="memory-disk"
        transition={250}
        onLoad={() => setLoaded(true)}
      />
    </View>
  );
}
