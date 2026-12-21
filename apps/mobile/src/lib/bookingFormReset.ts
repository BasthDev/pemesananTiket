let pendingReset = false;

export function markBookingFormReset() {
  pendingReset = true;
}

export function consumeBookingFormReset(): boolean {
  const was = pendingReset;
  pendingReset = false;
  return was;
}
