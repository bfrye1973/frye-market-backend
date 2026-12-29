// Engine 22 wave cards: one writer at a time for a file on disk, for the saved counts and for the memory of broken counts.
export const LOCK_STALE_MS = 10000;
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Runs fn while holding `<file>.lock`. waitMs = how long to wait for another writer. Returns {done: true, value} or {done: false, busy, error}. */
export function withFileLock(io, file, fn, {waitMs = 0} = {}) {
  const lock = `${file}.lock`, until = Date.now() + waitMs;
  for (let cleared = false; ;) {
    try { io.closeSync(io.openSync(lock, "wx")); break; } catch (err) {
      if (err?.code !== "EEXIST") return {done: false, busy: false, error: err};
      let stale = false;
      try { stale = Date.now() - io.statSync(lock).mtimeMs >= LOCK_STALE_MS; } catch { /* it just went away */ }
      if (stale && !cleared) { cleared = true; try { io.unlinkSync(lock); } catch { /* it just went away */ } continue; }
      if (Date.now() >= until) return {done: false, busy: true, error: err};
      pause(5);
    }
  }
  try { return {done: true, value: fn()}; } finally { try { io.unlinkSync(lock); } catch { /* a leftover lock is ignored after 10 seconds */ } }
}
