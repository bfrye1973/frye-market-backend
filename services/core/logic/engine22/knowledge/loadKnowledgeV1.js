// Engine 22 KNOWLEDGE BASE loader (owner 12/11 10:12 AZ: "all the learning data plus pic examples i send should be in the same
// place so everyone can learn"; "the ai bot … needs to see the same data has your learner bot").
// ONE loader for every Engine 22 reader: the Wave Reader AI, the Wave Coach, the Learner and the wave-read scheduled tasks
// (the agents / tasks read the same files in the same order, listed in docs/engine22/knowledge/README.md).
// Text lives in docs/engine22/knowledge/ (git). Owner chart pictures live on the Render disk only (never in git): see knowledgeImagesDir.
// PURE apart from reading files. Describes only: nothing here creates permission or changes a count.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const KNOWLEDGE_VERSION = "engine22.knowledge.v1";
export const ENGINE22_DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../docs/engine22");
const PERSISTENT = "/var/data/replay";

/** Read order (same for every reader). `rel` is relative to docs/engine22. */
export const KNOWLEDGE_FILES = Object.freeze([
  { key: "waveRules", rel: "WAVE_RULES.md", title: "ENGINE 22 RULEBOOK (owner's rules P1–P16; cite by ID)" },
  { key: "handbook", rel: "knowledge/HANDBOOK.md", title: "LEARNER HANDBOOK (how Brian reads waves, with cases)" },
  { key: "lessons", rel: "knowledge/LESSONS.md", title: "OWNER-APPROVED LESSONS (outrank your habits)" },
  { key: "examples", rel: "knowledge/EXAMPLES.md", title: "OWNER-LABELED EXAMPLES (outrank your habits)" },
  { key: "measuredRatios", rel: "knowledge/MEASURED_RATIOS.md", title: "MEASURED ES WAVE RATIOS" },
  { key: "gradedCalls", rel: "knowledge/GRADED_CALLS.md", title: "GRADED CALLS (shared memory: what was right and wrong)" },
  { key: "images", rel: "knowledge/IMAGES.md", title: "OWNER CHART PICTURES (index; files on the server disk)" },
]);

/**
 * Load every knowledge file. Missing files are "" (listed in `missing`), never a throw.
 * @returns {{version:string, files:{key:string, rel:string, chars:number, sha12:string}[], missing:string[], docs:Record<string,string>}}
 */
export function loadKnowledgeV1({ docsDir = ENGINE22_DOCS, readFile = fs.readFileSync, exists = fs.existsSync } = {}) {
  const docs = {}, files = [], missing = [];
  for (const f of KNOWLEDGE_FILES) {
    const p = path.join(docsDir, f.rel);
    let text = "";
    try { if (exists(p)) text = String(readFile(p, "utf8")); } catch { text = ""; }
    if (!text) missing.push(f.rel);
    docs[f.key] = text;
    files.push({ key: f.key, rel: f.rel, chars: text.length, sha12: createHash("sha256").update(text).digest("hex").slice(0, 12) });
  }
  return { version: KNOWLEDGE_VERSION, files, missing, docs };
}

/**
 * The knowledge text for a prompt: every file after the rulebook, in read order, each under its title. No trimming per file
 * (the old 6000-char trim cut the examples); one overall cap, and if it is ever hit the cut is labelled, never silent.
 */
export function knowledgeText(docs, { maxChars = 150000, skip = ["waveRules"] } = {}) {
  const parts = [];
  for (const f of KNOWLEDGE_FILES) {
    if (skip.includes(f.key)) continue;
    const t = String(docs?.[f.key] || "").trim();
    if (t) parts.push(`=== ${f.title} — docs/engine22/${f.rel} ===\n${t}`);
  }
  const all = parts.join("\n\n");
  return all.length <= maxChars ? all : `${all.slice(0, maxChars)}\n[KNOWLEDGE CUT AT ${maxChars} CHARS — tell the manager]`;
}

/** Where owner chart pictures live: the Render disk (never git). ENGINE22_KNOWLEDGE_IMAGES_DIR overrides. */
export function knowledgeImagesDir(env = process.env) {
  const explicit = String(env.ENGINE22_KNOWLEDGE_IMAGES_DIR || "").trim();
  if (explicit) return explicit;
  return path.join(fs.existsSync(PERSISTENT) ? PERSISTENT : os.tmpdir(), "engine22", "knowledge", "images");
}

/** Picture file names: date first, safe characters only, png / jpg / webp. */
export const IMAGE_NAME_RE = /^\d{4}-\d{2}-\d{2}_[A-Za-z0-9_-]{1,80}\.(png|jpe?g|webp)$/;
