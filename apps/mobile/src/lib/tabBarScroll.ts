// Auto-hide bottom tab bar: scroll ke bawah → hide, scroll ke atas /
// dekat atas → show. Semua logika jalan di UI thread (worklet) lewat
// useAnimatedScrollHandler — tidak ada setState / bridge JS per frame,
// jadi tetap smooth di Android low-end.
//
// Screens: gantikan ScrollView utama dengan Animated.ScrollView +
//   const handler = useAnimatedScrollHandler({
//     onScroll: (e) => { tabBarOnScroll(e.contentOffset.y); },
//   });
//   <Animated.ScrollView onScroll={handler} scrollEventThrottle={16} ...>
// FloatingTabBar membaca tabBarHidden langsung di useAnimatedStyle.

import { Easing, makeMutable, withTiming } from 'react-native-reanimated';

// 0 = terlihat, 1 = tersembunyi (di-drive withTiming di UI thread)
export const tabBarHidden = makeMutable(0);
const lastY = makeMutable(0);
const acc = makeMutable(0);

const TIMING = { duration: 220, easing: Easing.out(Easing.cubic) };

export function tabBarOnScroll(y: number) {
  'worklet';
  const dy = y - lastY.value;
  lastY.value = y;

  // Lompat besar (ganti tab / scrollTo) → jangan dianggap arah scroll.
  if (dy > 200 || dy < -200) {
    acc.value = 0;
    return;
  }
  // Dekat atas → selalu tampil.
  if (y < 80) {
    acc.value = 0;
    tabBarHidden.value = withTiming(0, TIMING);
    return;
  }

  acc.value += dy;
  if (acc.value > 32) {
    acc.value = 0;
    tabBarHidden.value = withTiming(1, TIMING); // scroll ke bawah → hide
  } else if (acc.value < -32) {
    acc.value = 0;
    tabBarHidden.value = withTiming(0, TIMING); // scroll ke atas → show
  }
}
