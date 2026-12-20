// Run-all step 0: Strategy 1 PAPER trade management (Engine 9 / 28A).
//
// Picks v1 or v2 by ENGINE9_MANAGEMENT_MODE (docs/engines/ENGINE9.md, design v2 item G):
//   LEGACY_ONLY (default, also when unset or unknown)  v1 jobs/autoManageCanonicalPaperLifecycle.js, exactly as before.
//   SHADOW_COMPARE                                       v1 as before, then v2 on its shadow store (posts nothing).
//                                                        The step's result is v1's; v2 can never fail the step.
//   V2_PAPER_ACTIVE                                      v2 jobs/engine9ManageTradesV2.js manages; v1 does not run.
// Each job runs in its own process, so v1's process.exit() calls are untouched.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Same rule as engine9ManageTradesV2.js readMode(); kept here so this step imports nothing heavy.
function readMode(env = process.env) {
  const m = String(env.ENGINE9_MANAGEMENT_MODE || "LEGACY_ONLY").trim().toUpperCase();
  return ["LEGACY_ONLY", "SHADOW_COMPARE", "V2_PAPER_ACTIVE"].includes(m) ? m : "LEGACY_ONLY";
}

const here = path.dirname(fileURLToPath(import.meta.url));
const V1 = path.join(here, "autoManageCanonicalPaperLifecycle.js");
const V2 = path.join(here, "engine9ManageTradesV2.js");

function runJob(file, env = process.env) {
  return new Promise((resolve) => {
    // Pass Node flags through (none in production; tests use one for a fixed clock).
    const child = spawn(process.execPath, [...process.execArgv, file], { cwd: path.resolve(here, ".."), env });
    let stdout = "";
    child.stdout.on("data", (d) => { stdout += d; process.stdout.write(d); });
    child.stderr.on("data", (d) => process.stderr.write(d));
    child.on("exit", (code) => resolve({ code: code ?? 1, stdout }));
    child.on("error", () => resolve({ code: 1, stdout }));
  });
}

function lastJson(text) {
  for (let at = text.lastIndexOf("\n{"); at >= -1; at = text.lastIndexOf("\n{", at - 1)) {
    try { return JSON.parse(text.slice(at + 1)); } catch { /* keep looking */ }
    if (at <= 0) break;
  }
  try { return JSON.parse(text); } catch { return null; }
}

const mode = readMode();
if (mode === "V2_PAPER_ACTIVE") {
  const v2 = await runJob(V2);
  process.exit(v2.code);
}

const v1 = await runJob(V1);
if (mode === "SHADOW_COMPARE") {
  const file = path.join(os.tmpdir(), `engine9-v1-result-${process.pid}.json`);
  try {
    fs.writeFileSync(file, JSON.stringify(lastJson(v1.stdout) || {}));
    await runJob(V2, { ...process.env, ENGINE9_V1_RESULT_FILE: file });
  } catch { /* shadow never fails the step */ } finally {
    try { fs.unlinkSync(file); } catch { /* gone */ }
  }
}
process.exit(v1.code);
