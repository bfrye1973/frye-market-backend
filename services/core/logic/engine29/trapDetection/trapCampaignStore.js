// services/core/logic/engine29/trapDetection/trapCampaignStore.js
// Engine 29 — file persistence for trap campaign memory.
// Persistence only; no detection logic.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Step 1b (#792): trap campaign memory lives on the persistent Render disk,
// like the Squeeze v2 campaign, so deploys and restarts no longer erase an
// active trap campaign. The old ephemeral file is migrated once (copy, never
// overwrite) and then left untouched as a read-only fallback.
const PERSISTENT_DIR = "/var/data/replay";

export const ENGINE29_TRAP_CAMPAIGN_LEGACY_FILE =
  path.resolve(
    __dirname,
    "../../../data/engine29-trap-campaign.json"
  );

export function resolveEngine29TrapCampaignFile({
  env = process.env,
  persistentDir = PERSISTENT_DIR,
  exists = fs.existsSync,
  legacyFile = ENGINE29_TRAP_CAMPAIGN_LEGACY_FILE,
} = {}) {
  if (env.ENGINE29_TRAP_CAMPAIGN_FILE) return env.ENGINE29_TRAP_CAMPAIGN_FILE;
  return exists(persistentDir)
    ? path.join(persistentDir, "engine29-trap-campaign.json")
    : legacyFile;
}

export const ENGINE29_TRAP_CAMPAIGN_FILE = resolveEngine29TrapCampaignFile();

// One-time copy of the legacy ephemeral campaign to the durable path.
// Never overwrites an existing durable file; ignores an unreadable legacy file.
export function migrateLegacyEngine29TrapCampaign({
  legacyFile = ENGINE29_TRAP_CAMPAIGN_LEGACY_FILE,
  durableFile = ENGINE29_TRAP_CAMPAIGN_FILE,
} = {}) {
  if (path.resolve(legacyFile) === path.resolve(durableFile)) return { migrated: false, reason: "SAME_PATH" };
  if (fs.existsSync(durableFile)) return { migrated: false, reason: "DURABLE_EXISTS" };
  if (!fs.existsSync(legacyFile)) return { migrated: false, reason: "NO_LEGACY" };
  let payload;
  try { payload = JSON.parse(fs.readFileSync(legacyFile, "utf8")); } catch { return { migrated: false, reason: "LEGACY_UNREADABLE" }; }
  writeEngine29TrapCampaign(payload, durableFile);
  return { migrated: true, reason: "COPIED_LEGACY_TO_DURABLE" };
}

export function readEngine29TrapCampaign(
  filePath = ENGINE29_TRAP_CAMPAIGN_FILE
) {
  if (!fs.existsSync(filePath)) return null;

  try {
    const payload = JSON.parse(
      fs.readFileSync(filePath, "utf8")
    );

    const campaign = payload?.campaign || null;

    if (!campaign) return null;

    const legacyStates = new Set([
      "LIQUIDITY_TEST",
      "LIQUIDITY_SWEEP",
      "FAILED_ACCEPTANCE",
    ]);

    if (
      legacyStates.has(String(campaign?.state || "")) ||
      legacyStates.has(String(campaign?.highestState || ""))
    ) {
      return null;
    }

    return campaign;
  } catch {
    return null;
  }
}

export function writeEngine29TrapCampaign(
  payload,
  filePath = ENGINE29_TRAP_CAMPAIGN_FILE
) {
  fs.mkdirSync(path.dirname(filePath), {
    recursive: true,
  });

  const tempPath =
    filePath + ".tmp-" + process.pid + "-" + Date.now();

  fs.writeFileSync(
    tempPath,
    JSON.stringify(payload, null, 2) + "\n",
    "utf8"
  );

  fs.renameSync(tempPath, filePath);
  return filePath;
}

export default {
  ENGINE29_TRAP_CAMPAIGN_FILE,
  ENGINE29_TRAP_CAMPAIGN_LEGACY_FILE,
  resolveEngine29TrapCampaignFile,
  migrateLegacyEngine29TrapCampaign,
  readEngine29TrapCampaign,
  writeEngine29TrapCampaign,
};
