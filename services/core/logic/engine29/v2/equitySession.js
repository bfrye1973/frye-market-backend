// Engine 29 v2 — US stock market hours in Arizona time (UTC-7 all year, no
// daylight saving), weekdays 07:30 <= AZ time < 14:00. Shared by the 1H
// participation check (#887) and the v2 stocks read (#919). Holidays are not
// modelled: no new Engine 25 reading then -> stale -> UNAVAILABLE.

export const EQUITY_SESSION_AZ = Object.freeze({ open: "07:30", close: "14:00", utcOffsetHours: -7 });

export function isEquitySessionOpenAz(now) {
  const az = new Date(Number(now) + EQUITY_SESSION_AZ.utcOffsetHours * 3600 * 1000);
  const day = az.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = az.getUTCHours() * 60 + az.getUTCMinutes();
  const hm = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  return mins >= hm(EQUITY_SESSION_AZ.open) && mins < hm(EQUITY_SESSION_AZ.close);
}
