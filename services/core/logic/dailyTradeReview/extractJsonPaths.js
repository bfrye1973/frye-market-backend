// services/core/logic/dailyTradeReview/extractJsonPaths.js
//
// Engine 28 Daily Trade Review (issue #493): bounded field reader for ES Replay
// snapshots. A snapshot is ~6-8 MB; the review needs a few KB of it. This
// scanner walks the raw bytes once, tracking object depth and keys, and
// JSON.parses only the values at the requested paths. It never builds the
// full object, and it stops as soon as every requested path has been found.
//
// Paths are arrays of object keys, e.g. ["strategies", "intraday_scalp@10m",
// "engine28APipelineDoctor"]. Arrays are skipped as opaque values (the review
// does not need to address into arrays). Read-only, no I/O.

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const LBRACE = 0x7b;
const RBRACE = 0x7d;
const LBRACKET = 0x5b;
const RBRACKET = 0x5d;
const COLON = 0x3a;
const COMMA = 0x2c;

function isWs(c) {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;
}

// Index just past the closing quote of the string that starts at `start` (a quote).
function stringEnd(buf, start) {
  let i = start + 1;
  for (;;) {
    const q = buf.indexOf(QUOTE, i);
    if (q < 0) throw new Error("UNTERMINATED_STRING");
    let bs = 0;
    for (let k = q - 1; k > start && buf[k] === BACKSLASH; k -= 1) bs += 1;
    if (bs % 2 === 0) return q + 1;
    i = q + 1;
  }
}

// Index just past the value that starts at `start` (first non-space byte of the value).
function valueEnd(buf, start) {
  const c = buf[start];
  if (c === QUOTE) return stringEnd(buf, start);
  if (c === LBRACE || c === LBRACKET) {
    let depth = 0;
    let i = start;
    while (i < buf.length) {
      const b = buf[i];
      if (b === QUOTE) {
        i = stringEnd(buf, i);
        continue;
      }
      if (b === LBRACE || b === LBRACKET) depth += 1;
      else if (b === RBRACE || b === RBRACKET) {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
      i += 1;
    }
    throw new Error("UNTERMINATED_CONTAINER");
  }
  // number / true / false / null
  let i = start;
  while (i < buf.length) {
    const b = buf[i];
    if (b === COMMA || b === RBRACE || b === RBRACKET || isWs(b)) break;
    i += 1;
  }
  return i;
}

function skipWs(buf, i) {
  while (i < buf.length && isWs(buf[i])) i += 1;
  return i;
}

/**
 * Extract values at `paths` from a JSON document held in `input` (Buffer or string).
 * Returns { found: { [pathKey]: value }, missing: [pathKey...] } where pathKey is
 * path.join(".") . Throws on malformed JSON along the walked route.
 */
export function extractJsonPaths(input, paths) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  const wanted = new Map(paths.map((p) => [p.join("\u0000"), p]));
  const prefixes = new Set();
  for (const p of paths) {
    for (let n = 1; n < p.length; n += 1) prefixes.add(p.slice(0, n).join("\u0000"));
  }
  const found = {};
  let remaining = wanted.size;

  // Walk the object starting at `start` (a "{") with key-path `trail`.
  function walkObject(start, trail) {
    let i = skipWs(buf, start + 1);
    if (buf[i] === RBRACE) return i + 1;
    for (;;) {
      i = skipWs(buf, i);
      if (buf[i] !== QUOTE) throw new Error("EXPECTED_KEY");
      const kEnd = stringEnd(buf, i);
      const key = JSON.parse(buf.toString("utf8", i, kEnd));
      i = skipWs(buf, kEnd);
      if (buf[i] !== COLON) throw new Error("EXPECTED_COLON");
      i = skipWs(buf, i + 1);
      const childTrail = trail.concat(key);
      const childKey = childTrail.join("\u0000");
      let end;
      if (wanted.has(childKey)) {
        end = valueEnd(buf, i);
        found[wanted.get(childKey).join(".")] = JSON.parse(buf.toString("utf8", i, end));
        remaining -= 1;
      } else if (prefixes.has(childKey) && buf[i] === LBRACE) {
        end = walkObject(i, childTrail);
      } else {
        end = valueEnd(buf, i);
      }
      if (remaining === 0) return -1; // done: stop scanning
      i = skipWs(buf, end);
      if (buf[i] === COMMA) {
        i += 1;
        continue;
      }
      if (buf[i] === RBRACE) return i + 1;
      throw new Error("EXPECTED_COMMA_OR_BRACE");
    }
  }

  const first = skipWs(buf, 0);
  if (buf[first] !== LBRACE) throw new Error("ROOT_NOT_OBJECT");
  walkObject(first, []);

  const missing = paths.map((p) => p.join(".")).filter((k) => !(k in found));
  return { found, missing };
}
