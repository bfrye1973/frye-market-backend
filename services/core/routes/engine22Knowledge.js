// Engine 22 KNOWLEDGE BASE — routes (under /api/v1). Owner 12/11: "all the learning data plus pic examples i send should be in the
// same place so everyone can learn". Text is in git (docs/engine22/knowledge/); owner chart PICTURES are on the Render disk only
// (never in git). Research only: nothing here trades, creates permission or changes a count.
//   GET  /engine22/knowledge                   the knowledge files (key, path, chars, sha) + the picture list
//   GET  /engine22/knowledge/images            picture list (name, bytes, saved time)
//   GET  /engine22/knowledge/images/:name      one picture (same openness as Engine 3's chart pictures)
//   POST /engine22/knowledge/images/:name      save one owner picture (raw image body). Header x-owner-key = ENGINE22_KNOWLEDGE_OWNER_KEY
//                                              (protected Render env var, >= 32 chars). No key set on the server = uploads refused.
//                                              Never overwrites: same name = 409. Max 10 MB. png / jpg / webp only (checked by bytes).

import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { loadKnowledgeV1, knowledgeImagesDir, IMAGE_NAME_RE, KNOWLEDGE_VERSION } from "../logic/engine22/knowledge/loadKnowledgeV1.js";

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

export function imageKind(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString("latin1", 1, 4) === "PNG") return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

export function ownerKeyOk(header, key) {
  if (typeof key !== "string" || key.length < 32 || typeof header !== "string") return false;
  const a = Buffer.from(header), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function listImages(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of (await fsp.readdir(dir)).sort()) {
    if (!IMAGE_NAME_RE.test(name)) continue;
    const st = await fsp.stat(path.join(dir, name));
    out.push({ name, bytes: st.size, savedAt: st.mtime.toISOString(), url: `/api/v1/engine22/knowledge/images/${name}` });
  }
  return out;
}

export function makeEngine22KnowledgeRouter({ env = process.env, docsDir } = {}) {
  const router = express.Router();
  const dir = () => knowledgeImagesDir(env);
  router.get("/engine22/knowledge", async (req, res) => {
    const k = loadKnowledgeV1(docsDir ? { docsDir } : {});
    return res.json({ ok: true, version: KNOWLEDGE_VERSION, researchOnly: true, files: k.files, missing: k.missing, images: await listImages(dir()) });
  });
  router.get("/engine22/knowledge/images", async (req, res) => res.json({ ok: true, images: await listImages(dir()) }));
  router.get("/engine22/knowledge/images/:name", (req, res) => {
    const { name } = req.params;
    if (!IMAGE_NAME_RE.test(name)) return res.status(400).json({ ok: false, error: "BAD_NAME" });
    const f = path.join(dir(), name);
    if (!fs.existsSync(f)) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    res.type(TYPES[name.split(".").pop().toLowerCase()]);
    return res.send(fs.readFileSync(f));
  });
  router.post("/engine22/knowledge/images/:name", express.raw({ type: () => true, limit: MAX_BYTES }), async (req, res) => {
    if (!ownerKeyOk(req.get("x-owner-key"), env.ENGINE22_KNOWLEDGE_OWNER_KEY)) return res.status(401).json({ ok: false, error: "OWNER_KEY_REQUIRED" });
    const { name } = req.params;
    if (!IMAGE_NAME_RE.test(name)) return res.status(400).json({ ok: false, error: "BAD_NAME", rule: "YYYY-MM-DD_words.png|jpg|webp" });
    const kind = imageKind(req.body);
    const ext = name.split(".").pop().toLowerCase().replace("jpeg", "jpg");
    if (!kind || kind !== ext) return res.status(415).json({ ok: false, error: "NOT_A_MATCHING_IMAGE" });
    await fsp.mkdir(dir(), { recursive: true });
    const f = path.join(dir(), name);
    try {
      await fsp.writeFile(f, req.body, { flag: "wx" });
    } catch (e) {
      if (e?.code === "EEXIST") return res.status(409).json({ ok: false, error: "ALREADY_EXISTS" });
      throw e;
    }
    return res.json({ ok: true, saved: { name, bytes: req.body.length, url: `/api/v1/engine22/knowledge/images/${name}` }, next: "add a row to docs/engine22/knowledge/IMAGES.md" });
  });
  return router;
}
