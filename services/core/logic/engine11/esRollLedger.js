// Engine 11 — ES roll ledger (research only).
// gap = next-contract close − old-contract close on the last 5m bar both contracts
// traded before the calendar switch (Massive per-contract bars). Measured by Engine 11.
// Owner Dec 15 2026: never used to move owner zones, wave labels or chart candles.
// Used only by the opt-in research series `continuous=back_adjusted`.
// A missing gap fails closed (no guessing). Add one line per roll, owner-approved.
export const ES_ROLL_LEDGER = Object.freeze([
  Object.freeze({ from: 'ESH2020', to: 'ESM2020', gap: -12.0, measuredBarStartUtc: '2020-03-13T20:55:00Z' }),
  Object.freeze({ from: 'ESM2020', to: 'ESU2020', gap: -11.25, measuredBarStartUtc: '2020-06-12T20:55:00Z' }),
  Object.freeze({ from: 'ESU2020', to: 'ESZ2020', gap: -10.25, measuredBarStartUtc: '2020-09-11T20:55:00Z' }),
  Object.freeze({ from: 'ESZ2020', to: 'ESH2021', gap: -7.5, measuredBarStartUtc: '2020-12-11T21:55:00Z' }),
  Object.freeze({ from: 'ESH2021', to: 'ESM2021', gap: -8.75, measuredBarStartUtc: '2021-03-12T21:55:00Z' }),
  Object.freeze({ from: 'ESM2021', to: 'ESU2021', gap: -9, measuredBarStartUtc: '2021-06-11T20:55:00Z' }),
  Object.freeze({ from: 'ESU2021', to: 'ESZ2021', gap: -9, measuredBarStartUtc: '2021-09-10T20:55:00Z' }),
  Object.freeze({ from: 'ESZ2021', to: 'ESH2022', gap: -7.5, measuredBarStartUtc: '2021-12-10T21:55:00Z' }),
  Object.freeze({ from: 'ESH2022', to: 'ESM2022', gap: -9.0, measuredBarStartUtc: '2022-03-11T21:55:00Z' }),
  Object.freeze({ from: 'ESM2022', to: 'ESU2022', gap: 1.25, measuredBarStartUtc: '2022-06-10T20:55:00Z' }),
  Object.freeze({ from: 'ESU2022', to: 'ESZ2022', gap: 17.75, measuredBarStartUtc: '2022-09-09T20:55:00Z' }),
  Object.freeze({ from: 'ESZ2022', to: 'ESH2023', gap: 32.75, measuredBarStartUtc: '2022-12-09T21:55:00Z' }),
  Object.freeze({ from: 'ESH2023', to: 'ESM2023', gap: 34.5, measuredBarStartUtc: '2023-03-10T21:55:00Z' }),
  Object.freeze({ from: 'ESM2023', to: 'ESU2023', gap: 43.75, measuredBarStartUtc: '2023-06-09T20:55:00Z' }),
  Object.freeze({ from: 'ESU2023', to: 'ESZ2023', gap: 49.25, measuredBarStartUtc: '2023-09-08T20:55:00Z' }),
  Object.freeze({ from: 'ESZ2023', to: 'ESH2024', gap: 52.75, measuredBarStartUtc: '2023-12-08T21:55:00Z' }),
  Object.freeze({ from: 'ESH2024', to: 'ESM2024', gap: 64, measuredBarStartUtc: '2024-03-08T21:55:00Z' }),
  Object.freeze({ from: 'ESM2024', to: 'ESU2024', gap: 64.5, measuredBarStartUtc: '2024-06-14T20:55:00Z' }),
  Object.freeze({ from: 'ESU2024', to: 'ESZ2024', gap: 60.75, measuredBarStartUtc: '2024-09-13T20:55:00Z' }),
  Object.freeze({ from: 'ESZ2024', to: 'ESH2025', gap: 70.25, measuredBarStartUtc: '2024-12-13T21:55:00Z' }),
  Object.freeze({ from: 'ESH2025', to: 'ESM2025', gap: 52.25, measuredBarStartUtc: '2025-03-14T20:55:00Z' }),
  Object.freeze({ from: 'ESM2025', to: 'ESU2025', gap: 51.75, measuredBarStartUtc: '2025-06-13T20:55:00Z' }),
  Object.freeze({ from: 'ESU2025', to: 'ESZ2025', gap: 56.75, measuredBarStartUtc: '2025-09-12T20:55:00Z' }),
  Object.freeze({ from: 'ESZ2025', to: 'ESH2026', gap: 59.75, measuredBarStartUtc: '2025-12-12T21:55:00Z' }),
  Object.freeze({ from: 'ESH2026', to: 'ESM2026', gap: 49.75, measuredBarStartUtc: '2026-03-13T20:55:00Z' }),
  Object.freeze({ from: 'ESM2026', to: 'ESU2026', gap: 62.25, measuredBarStartUtc: '2026-06-12T20:55:00Z' }),
  Object.freeze({ from: 'ESU2026', to: 'ESZ2026', gap: 67.75, measuredBarStartUtc: '2026-09-11T20:55:00Z' }),
  Object.freeze({ from: 'ESZ2026', to: 'ESH2027', gap: 63.75, measuredBarStartUtc: '2026-12-11T21:55:00Z' }),
]);

const BY_FROM = new Map(ES_ROLL_LEDGER.map((r) => [r.from, r]));

// Points to ADD to a bar of `contract` to put it on `target`'s prices.
export function cumulativeRollAdjustment(contract, target) {
  let sum = 0, c = contract, guard = 0;
  while (c !== target) {
    const r = BY_FROM.get(c);
    if (!r) throw Object.assign(new Error(`ROLL_GAP_MISSING ${c}`), { code: 'ROLL_GAP_MISSING' });
    sum += r.gap; c = r.to;
    if (++guard > 400) throw Object.assign(new Error('ROLL_CHAIN_LOOP'), { code: 'ROLL_CHAIN_LOOP' });
  }
  return Math.round(sum * 100) / 100;
}
