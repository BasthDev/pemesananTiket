// Pending redemption dipilih di halaman "Kupon Saya" lalu dipakai
// otomatis di tab Pesan — pola yang sama dengan bookingFormReset.
let pending: string | null = null;

export function setPendingRedemption(redemptionId: string) {
  pending = redemptionId;
}

export function consumePendingRedemption(): string | null {
  const v = pending;
  pending = null;
  return v;
}
