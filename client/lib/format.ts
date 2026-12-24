const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const whole = new Intl.NumberFormat("en-US");

export function formatUsd(cents: number) {
  return usd.format(cents / 100);
}

export function formatCount(value: number) {
  return whole.format(value);
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}
