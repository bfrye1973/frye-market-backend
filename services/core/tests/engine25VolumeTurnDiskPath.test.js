// Engine 25 Volume Turn: the default state folder must sit on Render's persistent disk,
// which backend-1 mounts at /var/data/replay (render service disk mountPath). /var/data itself is not
// writable by the service user, so a default outside the mount silently writes nothing (Dec 14 2026).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_VOLUME_TURN_DIR } from "../logic/engine25/volumeTurn/readVolumeTurnFiles.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DISK_MOUNT = "/var/data/replay";

assert.ok(DEFAULT_VOLUME_TURN_DIR.startsWith(`${DISK_MOUNT}/`), `reader default ${DEFAULT_VOLUME_TURN_DIR} is not under ${DISK_MOUNT}`);
const jobSrc = fs.readFileSync(path.join(here, "../jobs/updateEngine25VolumeTurn.js"), "utf8");
const m = jobSrc.match(/ENGINE25_VOLUME_TURN_DIR \|\| "([^"]+)"/);
assert.ok(m, "job default dir not found");
assert.equal(m[1], DEFAULT_VOLUME_TURN_DIR, "job and route must use the same default folder");
console.log("engine25VolumeTurnDiskPath: 2/2 pass");
