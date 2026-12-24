// Window aktifasi check-in — harus sinkron dengan backend
// (apps/api/internal/service/checkin.go → checkinGrace = 2 jam).
export const CHECKIN_GRACE_MS = 2 * 60 * 60 * 1000;

// legExpiryMs: batas akhir scan sebuah leg = tanggal keberangkatan + jam
// berangkat (WIB/UTC+7) + grace. Return null kalau tanggal/jam tidak lengkap —
// caller jangan menampilkan badge "Kadaluwarsa" jika null.
export function legExpiryMs(
  dateISO: string | null | undefined,
  depart?: string,
): number | null {
  if (!dateISO) return null;
  const d = dateISO.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const t = depart?.match(/(\d{1,2}):(\d{2})/);
  if (!d || !t) return null;
  // Date.UTC mengasumsikan UTC — kurangi 7 jam untuk mendapat instan WIB.
  const depUTC = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  return depUTC - 7 * 3600_000 + CHECKIN_GRACE_MS;
}

// isLegWindowPassed: true jika sekarang sudah lewat batas aktifasi leg tsb.
export function isLegWindowPassed(
  dateISO: string | null | undefined,
  depart: string | undefined,
  now = Date.now(),
): boolean {
  const exp = legExpiryMs(dateISO, depart);
  return exp !== null && now > exp;
}

// isDepartureDayPast: true jika tanggal keberangkatan sudah lewat (hari ini
// belum dihitung — jam berangkat belum tentu lewat). Dipakai di list riwayat
// yang tidak punya data jam keberangkatan.
export function isDepartureDayPast(
  dateISO: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!dateISO) return false;
  const d = new Date(`${dateISO}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return d.getTime() < today.getTime();
}
