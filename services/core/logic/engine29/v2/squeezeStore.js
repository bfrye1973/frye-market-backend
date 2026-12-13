// Engine 29 v2 — Squeeze card memory store, SHADOW ONLY (issue #842).
// Current squeeze, warnings, history, event log, last processed 5m bar,
// contract. Same shared helper as the other v2 card stores (atomic, durable disk).

import { resolveV2StateFile, readV2StateFile, writeV2StateFile } from "./v2StateFile.js";

export const ENGINE29_SQUEEZE_FILE = resolveV2StateFile(
  "engine29-vnext-squeeze.json",
  process.env.ENGINE29_SQUEEZE_FILE || null,
);

export function readEngine29SqueezeMemory(filePath = ENGINE29_SQUEEZE_FILE) {
  return readV2StateFile(filePath);
}

export function writeEngine29SqueezeMemory(memory, filePath = ENGINE29_SQUEEZE_FILE) {
  return writeV2StateFile(memory, filePath);
}

export default { ENGINE29_SQUEEZE_FILE, readEngine29SqueezeMemory, writeEngine29SqueezeMemory };
