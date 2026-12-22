// Auto-hide bottom tab bar saat scroll ke bawah, muncul lagi saat scroll
// ke atas. Dipakai bersama oleh semua ScrollView di tab (main).
// FloatingTabBar subscribe via subscribeTabBar; screens panggil onTabScroll
// dari prop onScroll ScrollView mereka (scrollEventThrottle={16}).

type Listener = (hidden: boolean) => void;

const listeners = new Set<Listener>();
let hidden = false;
let lastY = 0;
let acc = 0;

function emit(h: boolean) {
  if (h === hidden) return;
  hidden = h;
  listeners.forEach((l) => l(h));
}

export function subscribeTabBar(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Panggil dari onScroll ScrollView: e.nativeEvent.contentOffset.y
export function onTabScroll(y: number) {
  const dy = y - lastY;
  lastY = y;

  // Lompat besar (ganti tab / scrollTo) → jangan dianggap arah scroll.
  if (Math.abs(dy) > 200) {
    acc = 0;
    return;
  }
  // Dekat atas → selalu tampil.
  if (y < 80) {
    acc = 0;
    emit(false);
    return;
  }

  acc += dy;
  if (acc > 32) {
    acc = 0;
    emit(true); // scroll ke bawah → hide
  } else if (acc < -32) {
    acc = 0;
    emit(false); // scroll ke atas → show
  }
}
