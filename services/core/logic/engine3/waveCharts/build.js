// Engine 3 WAVE CHARTS — one call makes all four chart models for one moment. PURE.

import { WAVE_CHARTS, WAVE_CHARTS_VERSION } from "./config.js";
import { candlesFor, windowOf, tradingDays } from "./bars.js";
import { wavesFromCards } from "./waves.js";
import { buildWaveChart } from "./chart.js";
import { levelsFromEngine18 } from "../picture/makePictures.js";
import { normalize1m, TF_MS } from "../picture/candles.js";

/** @param {object} p {now, barsByTf:{5m,10m,15m,1h}, zones (all owner zones), engine18 (record at or before now), waveInputs} */
export function buildWaveCharts({ now, barsByTf, zones = [], engine18 = null, waveInputs = null }) {
  const price = normalize1m(barsByTf["5m"]).filter((b) => b.startMs + TF_MS["5m"] <= now).at(-1)?.close ?? null;
  const waves = wavesFromCards(waveInputs, now);
  const levels = levelsFromEngine18(engine18).filter((l) => l.kind !== "E22") // buy / sell / POC, as on Engine 3's pictures
    .map((l) => ({ ...l, label: l.label.replace("swept & held · swept ", "swept & held ") })); // "BUY 7400 · swept & held 7×"
  const notes = engine18 ? [] : ["NO LIQUIDITY LINES: ENGINE 18 HAS NO RECORD FOR THIS TIME"];
  const charts = {}, meta = {};
  for (const [name, view] of Object.entries(WAVE_CHARTS)) {
    const candles = windowOf(candlesFor(view.tf, barsByTf, now), view);
    charts[name] = buildWaveChart({ title: view.title, tf: view.tf, candles, zones, levels, waves, price, contract: waves.contract, asOfMs: now, notes });
    meta[name] = { tf: view.tf, candles: candles.length, tradingDays: tradingDays(candles), fromMs: candles[0]?.startMs ?? null };
  }
  return { schema: "engine3.waveCharts.v1", version: WAVE_CHARTS_VERSION, describesOnly: true, noExecution: true, asOfMs: now, price, waves, levels, charts, meta };
}
