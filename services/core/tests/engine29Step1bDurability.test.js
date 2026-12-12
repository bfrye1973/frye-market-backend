// Engine 29 Step 1b (#792) — durable trap store, atomic receipts, one-build lock.
// Synthetic data only; temp directories only.

import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const LOCK_MODULE = fileURLToPath(new URL("../logic/engine29/buildLock.js", import.meta.url));

import {
  resolveEngine29TrapCampaignFile,
  migrateLegacyEngine29TrapCampaign,
  readEngine29TrapCampaign,
  writeEngine29TrapCampaign,
} from "../logic/engine29/trapDetection/trapCampaignStore.js";
import { recordEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import {
  acquireEngine29BuildLock, releaseEngine29BuildLock, withEngine29BuildLock,
} from "../logic/engine29/buildLock.js";
import { readReceiptDir } from "../qa/engine29Step0/extractReplayCohorts.js";

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const campaign = (id) => ({ version: "engine29.trapCampaign.v1", active: true,
  campaign: { campaignId: id, state: "TRAP_CONFIRMED", highestState: "TRAP_CONFIRMED" } });

// ---------- durable trap campaign store ----------

test("1b store: durable /var/data/replay path when the disk exists; env override wins; legacy otherwise", () => {
  const legacy = "/legacy/engine29-trap-campaign.json";
  assert.equal(resolveEngine29TrapCampaignFile({ env: {}, persistentDir: "/var/data/replay", exists: () => true, legacyFile: legacy }),
    "/var/data/replay/engine29-trap-campaign.json");
  assert.equal(resolveEngine29TrapCampaignFile({ env: {}, persistentDir: "/var/data/replay", exists: () => false, legacyFile: legacy }), legacy);
  assert.equal(resolveEngine29TrapCampaignFile({ env: { ENGINE29_TRAP_CAMPAIGN_FILE: "/x.json" }, exists: () => true, legacyFile: legacy }), "/x.json");
});

test("1b store: legacy campaign is copied once to the durable path and survives a 'restart'", () => {
  const dir = tmp("e29trap-");
  const legacyFile = path.join(dir, "ephemeral", "engine29-trap-campaign.json");
  const durableFile = path.join(dir, "durable", "engine29-trap-campaign.json");
  writeEngine29TrapCampaign(campaign("TRAP-A"), legacyFile);

  assert.deepEqual(migrateLegacyEngine29TrapCampaign({ legacyFile, durableFile }), { migrated: true, reason: "COPIED_LEGACY_TO_DURABLE" });
  assert.equal(readEngine29TrapCampaign(durableFile).campaignId, "TRAP-A");

  // A deploy wipes the ephemeral folder; durable memory remains.
  fs.rmSync(path.dirname(legacyFile), { recursive: true, force: true });
  assert.equal(readEngine29TrapCampaign(durableFile).campaignId, "TRAP-A");
});

test("1b store: migration never overwrites a durable campaign and ignores unreadable legacy files", () => {
  const dir = tmp("e29trap-");
  const legacyFile = path.join(dir, "legacy.json");
  const durableFile = path.join(dir, "durable.json");
  writeEngine29TrapCampaign(campaign("NEW-DURABLE"), durableFile);
  writeEngine29TrapCampaign(campaign("OLD-LEGACY"), legacyFile);
  assert.equal(migrateLegacyEngine29TrapCampaign({ legacyFile, durableFile }).reason, "DURABLE_EXISTS");
  assert.equal(readEngine29TrapCampaign(durableFile).campaignId, "NEW-DURABLE");

  const durable2 = path.join(dir, "durable2.json");
  fs.writeFileSync(legacyFile, "{broken");
  assert.equal(migrateLegacyEngine29TrapCampaign({ legacyFile, durableFile: durable2 }).reason, "LEGACY_UNREADABLE");
  assert.equal(fs.existsSync(durable2), false);
  assert.equal(migrateLegacyEngine29TrapCampaign({ legacyFile: path.join(dir, "none.json"), durableFile: durable2 }).reason, "NO_LEGACY");
  assert.equal(migrateLegacyEngine29TrapCampaign({ legacyFile: durableFile, durableFile }).reason, "SAME_PATH");
});

// ---------- atomic, append-only receipts ----------

test("1b receipts: written atomically, no temp file left, readable by the strict reader", () => {
  const base = tmp("e29rcpt-");
  const ctx = { schema: "engine29.downstreamContext.v1", timestamp: "2026-12-08T15:00:00.000Z", lanes: {} };
  const file = recordEngine29DownstreamContext(ctx, { replayBaseDir: base, now: new Date("2026-12-08T15:00:00.000Z") });
  const dir = path.dirname(file);
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)], "only the final receipt, no .tmp leftovers");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), ctx);
  const read = readReceiptDir(path.join(base, "replay", "engine29"), { from: "2026-12-08", to: "2026-12-08" });
  assert.equal(read.contexts.length, 1);
  assert.deepEqual(read.rejections, {});
});

test("1b receipts: a crash leftover temp file is invisible to readers and never a corrupt receipt", () => {
  const base = tmp("e29rcpt-");
  const dir = path.join(base, "replay", "engine29", "2026-12-08");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ".tmp-123-2026-12-08T15-00-00-000Z-11111111-1111-4111-8111-111111111111.json"), "{trunc");
  const read = readReceiptDir(path.join(base, "replay", "engine29"), { from: "2026-12-08", to: "2026-12-08" });
  assert.equal(read.contexts.length, 0);
  assert.equal(read.rejections.PARSE_ERROR, undefined, "a half-written temp is not counted as a corrupt receipt");
  assert.equal(read.perDay["2026-12-08"].rejectedByReason.BAD_FILE_NAME, 1);
});

test("1b receipts: append-only — two receipts at the same instant get distinct names, none replaced", () => {
  const base = tmp("e29rcpt-");
  const at = new Date("2026-12-08T15:00:00.000Z");
  const a = recordEngine29DownstreamContext({ n: 1 }, { replayBaseDir: base, now: at });
  const b = recordEngine29DownstreamContext({ n: 2 }, { replayBaseDir: base, now: at });
  assert.notEqual(a, b);
  assert.equal(JSON.parse(fs.readFileSync(a, "utf8")).n, 1);
  assert.equal(JSON.parse(fs.readFileSync(b, "utf8")).n, 2);
});

// ---------- one-build lock ----------

test("1b lock: second build skips while the first holds the lock; released afterwards", async () => {
  const lockFile = path.join(tmp("e29lock-"), "engine29-build.lock");
  let inner;
  const outer = await withEngine29BuildLock(lockFile, async () => {
    inner = await withEngine29BuildLock(lockFile, async () => "SHOULD_NOT_RUN");
    return "FIRST_RAN";
  });
  assert.equal(outer, "FIRST_RAN");
  assert.equal(inner.skipped, true);
  assert.equal(inner.reason, "SKIPPED_LOCKED");
  assert.equal(inner.holder.pid, process.pid);
  assert.equal(fs.existsSync(lockFile), false, "lock released");
});

test("1b lock: released even when the build throws", async () => {
  const lockFile = path.join(tmp("e29lock-"), "engine29-build.lock");
  await assert.rejects(withEngine29BuildLock(lockFile, async () => { throw new Error("boom"); }), /boom/);
  assert.equal(fs.existsSync(lockFile), false);
});

test("1b lock: a dead holder's lock is reclaimed once", () => {
  const lockFile = path.join(tmp("e29lock-"), "engine29-build.lock");
  const now = Date.parse("2026-12-08T15:00:00Z");
  fs.writeFileSync(lockFile, JSON.stringify({ pid: 999999, token: "old", acquiredAtMs: now }));
  const got = acquireEngine29BuildLock(lockFile, { now, isAlive: () => false });
  assert.equal(got.acquired, true);
  assert.equal(got.brokeDead, true);
  assert.deepEqual(releaseEngine29BuildLock(lockFile, { token: got.token }), { released: true });
});

test("1b lock: a LIVE holder is never broken on age (overdue is reported, build still skipped)", () => {
  const lockFile = path.join(tmp("e29lock-"), "engine29-build.lock");
  const now = Date.parse("2026-12-08T15:00:00Z");
  const held = { pid: 4242, token: "live", acquiredAtMs: now - 45 * 60 * 1000 };
  fs.writeFileSync(lockFile, JSON.stringify(held));
  const got = acquireEngine29BuildLock(lockFile, { now, isAlive: () => true });
  assert.equal(got.acquired, false);
  assert.equal(got.reason, "LOCKED_OVERDUE");
  assert.deepEqual(JSON.parse(fs.readFileSync(lockFile, "utf8")), held, "live lock untouched");
  const fresh = { pid: 4242, token: "live2", acquiredAtMs: now - 60 * 1000 };
  fs.writeFileSync(lockFile, JSON.stringify(fresh));
  assert.equal(acquireEngine29BuildLock(lockFile, { now, isAlive: () => true }).reason, "LOCKED");
});

test("1b lock: a malformed / mid-write lock is not deleted", () => {
  const lockFile = path.join(tmp("e29lock-"), "engine29-build.lock");
  fs.writeFileSync(lockFile, "{\"pid\":");
  const got = acquireEngine29BuildLock(lockFile, { isAlive: () => false });
  assert.equal(got.acquired, false);
  assert.equal(got.reason, "LOCKED_UNREADABLE");
  assert.equal(fs.readFileSync(lockFile, "utf8"), "{\"pid\":");
});

test("1b lock: release needs the matching token — an old build cannot remove a newer lock", () => {
  const lockFile = path.join(tmp("e29lock-"), "engine29-build.lock");
  const first = acquireEngine29BuildLock(lockFile);
  // Simulate: first lock lost (e.g. reclaimed after a confirmed crash) and a new build took it.
  fs.rmSync(lockFile);
  const second = acquireEngine29BuildLock(lockFile);
  assert.equal(second.acquired, true);
  assert.deepEqual(releaseEngine29BuildLock(lockFile, { token: first.token }), { released: false, reason: "NOT_OWNER" });
  assert.equal(fs.existsSync(lockFile), true);
  assert.deepEqual(releaseEngine29BuildLock(lockFile, { token: second.token }), { released: true });
  assert.deepEqual(releaseEngine29BuildLock(lockFile, { token: second.token }), { released: false, reason: "NO_LOCK" });
});

test("1b lock: two real processes — exactly one acquires", () => {
  const dir = tmp("e29lock-");
  const lockFile = path.join(dir, "engine29-build.lock");
  const holder = acquireEngine29BuildLock(lockFile);
  assert.equal(holder.acquired, true);
  const script = `import { acquireEngine29BuildLock } from ${JSON.stringify(LOCK_MODULE)};
    console.log(JSON.stringify(acquireEngine29BuildLock(${JSON.stringify(lockFile)})));`;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
  const got = JSON.parse(child.stdout.trim());
  assert.equal(got.acquired, false);
  assert.equal(got.holder.pid, process.pid);
  assert.equal(got.reason, "LOCKED");
  releaseEngine29BuildLock(lockFile, { token: holder.token });
});
