import React, { useEffect, useState } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

interface Props {
  children: React.ReactNode;
  beginY?: number;
  beginX?: number;
  duration?: number;
  delay?: number;
  /** When provided, replays the animation every time it becomes true. */
  active?: boolean;
  style?: StyleProp<ViewStyle>;
}

export default function FadeSlideIn({
  children,
  beginY = -20,
  beginX,
  duration = 350,
  delay = 0,
  active,
  style,
}: Props) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (active === false) {
      progress.setValue(0);
      return;
    }
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress, duration, delay, active]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [beginY, 0],
              }),
            },
            ...(beginX !== undefined
              ? [
                  {
                    translateX: progress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [beginX, 0],
                    }),
                  },
                ]
              : []),
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
