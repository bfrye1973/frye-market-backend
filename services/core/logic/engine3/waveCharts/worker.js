// Engine 3 WAVE CHARTS — draws the four charts in a separate thread, so the server (and Engine 3's own pictures) never waits.
import { parentPort, workerData } from "node:worker_threads";
import { buildWaveCharts } from "./build.js";
import { renderPng } from "../picture/renderPng.js";

const { charts, ...info } = buildWaveCharts(workerData);
const png = Object.fromEntries(Object.entries(charts).map(([k, m]) => [k, renderPng(m)]));
parentPort.postMessage({ info, png });
