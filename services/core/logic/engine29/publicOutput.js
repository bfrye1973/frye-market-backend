// Engine 29 — public/persisted output projection (Step 1a, #792).
//
// Engine 29 reads ES bars in-process to build its lanes. Those raw bar rows
// must not be persisted into the canonical file or served by the public API
// (licensed market data; ~304 KB of ~650 KB per build was one array of 1,490
// ES 10m bars at moveCharacter.esLiveMonitor.bars). No consumer reads them
// from the output (docs/engine29/STEP0_DEPENDENCY_INVENTORY.md); the raw
// history lives in the protected ES bar archive.
//
// Scope of the guarantee (narrowed after ChatGPT review of PR #794): the
// audited raw ES series (moveCharacter.esLiveMonitor.bars) is removed. As a
// best-effort guard, any other array of 2+ bar objects in the long form
// (open/high/low/close) or the short form (o/h/l/c) is removed too. Single
// bar objects (e.g. `latest`) and one-row arrays are kept; whether a single
// latest bar is acceptable under the data license is a separate owner check.
// This is not a general compliance guarantee for every possible schema.
// Pure: never mutates its input. Signal content is otherwise unchanged.
// Re-projecting an already projected output keeps (and merges) the recorded
// removal paths, so the GET route never resets the audit metadata.

export const ENGINE29_PUBLIC_OUTPUT_SCHEMA = "engine29.publicOutput.v1";

function isBar(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const longForm = "open" in value && "high" in value && "low" in value && "close" in value;
  const shortForm = "o" in value && "h" in value && "l" in value && "c" in value;
  return longForm || shortForm;
}

function isBarArray(value) {
  return Array.isArray(value) && value.length > 1 && value.every(isBar);
}

function summarize(bars) {
  const times = bars.map((b) => Number(b?.time ?? b?.t)).filter(Number.isFinite);
  return {
    rawBarsRemoved: true,
    count: bars.length,
    firstTime: times.length ? Math.min(...times) : null,
    lastTime: times.length ? Math.max(...times) : null,
  };
}

function project(value, pathParts, removed) {
  if (isBarArray(value)) {
    removed.push(pathParts.join("."));
    return summarize(value);
  }
  if (Array.isArray(value)) return value.map((v, i) => project(v, [...pathParts, String(i)], removed));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = project(v, [...pathParts, k], removed);
    return out;
  }
  return value;
}

export function compactEngine29PublicOutput(output) {
  const removed = [];
  const projected = project(output, [], removed);
  if (projected && typeof projected === "object" && !Array.isArray(projected)) {
    const prior = Array.isArray(output?.publicOutput?.rawBarArraysRemoved) ? output.publicOutput.rawBarArraysRemoved : [];
    projected.publicOutput = {
      schema: ENGINE29_PUBLIC_OUTPUT_SCHEMA,
      rawBarArraysRemoved: [...new Set([...prior, ...removed])].sort(),
      note: "Raw OHLC bar arrays are not persisted or served; each is replaced by {rawBarsRemoved,count,firstTime,lastTime}.",
    };
  }
  return { output: projected, removed };
}

export default compactEngine29PublicOutput;
