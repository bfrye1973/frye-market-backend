// Engine 29 Step 0 (#792) — read-only dependency inventory.
//
// Lists every file outside logic/engine29 that imports Engine 29 modules, reads
// Engine 29 files/routes, or reads Engine 29 output fields, with the field
// paths it reads. Read-only: scans source text, writes nothing unless --out.
//
// Usage:
//   node services/core/qa/engine29Step0/inventoryDependencies.js \
//     [--frontend /path/to/frye-dashboard] [--out report.json]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), "../../../..");

const SKIP_DIRS = new Set(["node_modules", ".git", "build", "dist", "coverage"]);
const CODE_EXT = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".py", ".yml", ".yaml", ".sh"]);

// Variable names that hold Engine 29 output in consumers (reviewed by hand, Dec 11 2026).
const ALIAS_RE = /\b(engine29(?:Data|Stress|Downstream|Output|Context|Payload|Canonical)?|e29|crossMarketStress)\b/;
const FIELD_RE = /\b(engine29(?:Data|Stress|Downstream|Output|Context|Payload|Canonical)?|e29|crossMarketStress)\s*\??\.\s*([A-Za-z_$][\w$]*(?:\s*\??\.\s*[A-Za-z_$][\w$]*)*)/g;
const FILE_RE = /engine29-(?:cross-market-stress|trap-campaign|squeeze-v2-campaign)\.json|replay\/engine29|\/api\/v1\/engine29\/[\w/-]+|engine29\/(?:cross-market-stress|update|dashboard-refresh|receipt)[\w/-]*/g;
const IMPORT_RE = /from\s+["']([^"']*engine29[^"']*)["']/g;

export function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (CODE_EXT.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

export function classify(rel) {
  if (/\/tests?\//.test(rel) || /\.test\.[jt]sx?$/.test(rel)) return "TEST";
  if (/services\/core\/logic\/engine29\//.test(rel)) return "ENGINE29_INTERNAL";
  if (/\.github\/workflows\//.test(rel)) return "CI_WORKFLOW";
  if (/\/qa\//.test(rel)) return "QA_SCRIPT";
  if (/^src\//.test(rel)) return "FRONTEND";
  return "CONSUMER";
}

export function scanText(text) {
  const imports = [...text.matchAll(IMPORT_RE)].map((m) => m[1]);
  const files = [...new Set([...text.matchAll(FILE_RE)].map((m) => m[0]))];
  const fields = new Set();
  for (const m of text.matchAll(FIELD_RE)) {
    fields.add(`${m[1]}.${m[2].replace(/\s+/g, "").replace(/\?/g, "")}`);
  }
  return { imports, files, fields: [...fields].sort() };
}

export function inventory({ roots }) {
  const rows = [];
  for (const { root, label } of roots) {
    for (const file of walk(root)) {
      const rel = path.relative(root, file);
      const kind = classify(rel);
      if (kind === "ENGINE29_INTERNAL" || kind === "TEST") continue;
      if (rel.startsWith(`services${path.sep}core${path.sep}qa${path.sep}engine29Step0`)) continue;
      const text = fs.readFileSync(file, "utf8");
      if (!/engine29|Engine29|ENGINE29|crossMarketStress/.test(text)) continue;
      const { imports, files, fields } = scanText(text);
      const mentionsAlias = ALIAS_RE.test(text);
      if (!imports.length && !files.length && !fields.length && !mentionsAlias) continue;
      rows.push({ repo: label, file: rel, kind, imports, files, fields });
    }
  }
  return rows.sort((a, b) => (a.repo + a.file).localeCompare(b.repo + b.file));
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const roots = [{ root: REPO_ROOT, label: "frye-market-backend" }];
  const fe = arg("--frontend");
  if (fe) roots.push({ root: path.resolve(fe), label: "frye-dashboard" });
  const rows = inventory({ roots });
  const report = { schema: "engine29.step0.dependencyInventory.v1", generatedAt: new Date().toISOString(), rows };
  const out = arg("--out");
  if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
  for (const r of rows) {
    console.log(`${r.repo} ${r.kind.padEnd(12)} ${r.file}`);
    for (const i of r.imports) console.log(`    import ${i}`);
    for (const f of r.files) console.log(`    file/route ${f}`);
    for (const f of r.fields) console.log(`    field ${f}`);
  }
}
