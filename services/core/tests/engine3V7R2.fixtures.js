// Engine 3 v7 R2 fixtures (synthetic, sanitized). Dec 2 day shape for zone NEG 7,420.25-7,445.25
// (midline 7,432.75), built like Case 001: 10m bar specs (open, high, low, close, 5m mid-close `m`)
// expanded into a smooth 1m path, 03:00-11:50 (incl. the 05:10-05:50 band stay, the 06:03-06:12 dip and the
// 07:30 pop back into the band: Sentinel #534 finding 2). Prices are the owner-read chart shape rounded to 0.5 pt, EXCEPT the
// closes that sit exactly at / within 0.5 pt of the midline (06:35, 10:40, 11:00), which keep their exact
// distance from the midline because the R2 hold-band rule turns on it. No volume, no raw bars.
import { az, from10m } from "./engine3V7.fixtures.js";

export const DEC2 = { low: 7420.25, high: 7445.25, midline: 7432.75 };
export const DEC2_NEXT_BELOW = { zoneId: "Z0", low: 7325.25, high: 7378.5 };

export function dec2Day({ wick = 0.75 } = {}) {
  const t0 = az("2026-12-02", "03:00");
  const s = [];
  for (let i = 0; i < 6; i++) s.push({ o: 7400, h: 7401.5, l: 7398.5, c: 7400, m: 7400.5 });  // 03:00-03:50 quiet
  // 04:00-05:50 (Sentinel #534 finding 2): the real climb and the 05:10-05:50 stay at the bottom edge / band.
  s.push({ o: 7400, h: 7403, l: 7396, c: 7402.5, m: 7402 });                   // 04:00
  s.push({ o: 7402.5, h: 7403.5, l: 7400, c: 7402, m: 7401.5 });               // 04:10
  s.push({ o: 7402, h: 7406, l: 7401.5, c: 7404.5, m: 7405 });                 // 04:20
  s.push({ o: 7404.5, h: 7407, l: 7404, c: 7406, m: 7406 });                   // 04:30
  s.push({ o: 7406, h: 7413, l: 7405.5, c: 7413, m: 7408 });                   // 04:40
  s.push({ o: 7413, h: 7414.5, l: 7411.5, c: 7413, m: 7413 });                 // 04:50
  s.push({ o: 7413, h: 7414.5, l: 7408, c: 7412.5, m: 7409.5 });               // 05:00
  s.push({ o: 7412.5, h: 7418.5, l: 7411, c: 7418, m: 7414 });                 // 05:10 into the band
  s.push({ o: 7418, h: 7424, l: 7417, c: 7417, m: 7420, hiMin: 6 });           // 05:20 pokes into the zone
  s.push({ o: 7417, h: 7422.5, l: 7415.5, c: 7419.5, m: 7420.5 });             // 05:30
  s.push({ o: 7419.5, h: 7422, l: 7419.5, c: 7420.5, m: 7421.5 });             // 05:40
  s.push({ o: 7420.5, h: 7423, l: 7420.5, c: 7420.5, m: 7422 });               // 05:50
  s.push({ o: 7420.5, h: 7421, l: 7411, c: 7415, m: 7412, loMin: 4 });         // 06:00 dips below the band (06:03-06:12)
  s.push({ o: 7415, h: 7421.5, l: 7413, c: 7420.5, m: 7416.5 });               // 06:10 back in
  s.push({ o: 7420.5, h: 7429.5, l: 7420, c: 7428, m: 7426.5 });               // 06:20
  // 06:30: 5m 06:30 closes 2.5 above the midline, 06:35 closes exactly AT the midline (10m close = AT).
  s.push({ o: 7428, h: 7438, l: 7427, c: 7432.75, m: 7435.25, hiMin: 3 });
  // 06:40: 5m 06:40 closes 2.75 above (wick), 06:45 back under: the 10m closes 4 under the midline.
  s.push({ o: 7432.75, h: 7436, l: 7428, c: 7428.75, m: 7435.5, hiMin: 2, loMin: 8 });
  s.push({ o: 7428.75, h: 7432.5, l: 7427, c: 7432, m: 7431.5 });               // 06:50 back up under the midline
  s.push({ o: 7432, h: 7434.5, l: 7423.5, c: 7424, m: 7430, hiMin: 2, loMin: 9 }); // 07:00 Short 1 bar
  s.push({ o: 7424, h: 7425, l: 7415.5, c: 7416, m: 7419.5 });                  // 07:10 flush through the bottom
  s.push({ o: 7416, h: 7416.5, l: 7404.5, c: 7405, m: 7410 });                  // 07:20
  s.push({ o: 7405, h: 7418.5, l: 7395, c: 7396.5, m: 7407.5, hiMin: 3, loMin: 9 }); // 07:30 pops back into the band, then down
  s.push({ o: 7396.5, h: 7430, l: 7396, c: 7428.5, m: 7414, hiMin: 9 });        // 07:40 one large green bar back up
  s.push({ o: 7428.5, h: 7438, l: 7423, c: 7424.5, m: 7433.5, hiMin: 2, loMin: 8 }); // 07:50 rejection at the midline
  s.push({ o: 7424.5, h: 7430, l: 7419.5, c: 7420, m: 7426, hiMin: 3 });        // 08:00 Short 2 entry bar
  s.push({ o: 7420, h: 7427, l: 7401.5, c: 7408.5, m: 7415.5, hiMin: 1, loMin: 8 }); // 08:10
  s.push({ o: 7408, h: 7415.5, l: 7396, c: 7398, m: 7402 });                    // 08:20
  s.push({ o: 7398, h: 7407, l: 7396.5, c: 7400, m: 7398 });                    // 08:30
  s.push({ o: 7400, h: 7411, l: 7398.5, c: 7408.5, m: 7404.5 });                // 08:40
  s.push({ o: 7408.5, h: 7415, l: 7404, c: 7413, m: 7405 });                    // 08:50
  s.push({ o: 7413, h: 7421.5, l: 7408.5, c: 7420, m: 7416 });                  // 09:00
  s.push({ o: 7420, h: 7427.5, l: 7414.5, c: 7417.5, m: 7423 });                // 09:10
  s.push({ o: 7417.5, h: 7419, l: 7403, c: 7412.5, m: 7406 });                  // 09:20
  s.push({ o: 7412.5, h: 7417, l: 7407.5, c: 7410.5, m: 7416.5 });              // 09:30
  s.push({ o: 7410.5, h: 7416, l: 7408.5, c: 7414.5, m: 7410.5 });              // 09:40
  s.push({ o: 7414.5, h: 7420, l: 7414.5, c: 7416, m: 7418.5 });                // 09:50
  s.push({ o: 7416, h: 7419.5, l: 7408, c: 7416, m: 7412 });                    // 10:00
  s.push({ o: 7416, h: 7417.5, l: 7411, c: 7413.5, m: 7412 });                  // 10:10
  s.push({ o: 7413.5, h: 7422.5, l: 7410.5, c: 7422, m: 7416.5 });              // 10:20 back into the zone from below
  s.push({ o: 7422, h: 7431, l: 7420.5, c: 7429.75, m: 7425.5 });              // 10:30 climb to the midline
  // 10:40: 5m 10:40 closes 0.5 above the midline (inside the hold band = a hold for the sellers), 10:45 under.
  s.push({ o: 7429.75, h: 7433.75, l: 7427, c: 7430.25, m: 7433.25, hiMin: 4 });
  s.push({ o: 7430.25, h: 7437.25, l: 7428, c: 7431.5, m: 7430.75, hiMin: 3 }); // 10:50 wick above, capped
  // 11:00: 5m 11:00 closes exactly AT the midline, 11:05 under.
  s.push({ o: 7431.5, h: 7433, l: 7426.5, c: 7430.75, m: 7432.75 });
  s.push({ o: 7430.75, h: 7434, l: 7427, c: 7433.5, m: 7428.5 });               // 11:10
  s.push({ o: 7433.5, h: 7435, l: 7426.5, c: 7428, m: 7429, hiMin: 2 });        // 11:20 midday cap
  s.push({ o: 7428, h: 7429, l: 7419.5, c: 7421, m: 7424 });                    // 11:30 down
  s.push({ o: 7421, h: 7427, l: 7420.5, c: 7423, m: 7424.5 });                  // 11:40
  return { t0, b1: from10m(t0, s, wick) };
}
