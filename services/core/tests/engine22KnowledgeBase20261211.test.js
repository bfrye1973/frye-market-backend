// Engine 22 Knowledge Base (owner 12/11 10:12–10:15 AZ): one loader, the Wave Reader AI sees the same files as the Learner,
// no 6000-char trim, owner pictures on disk only (key-protected upload). Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadKnowledgeV1, knowledgeText, KNOWLEDGE_FILES, IMAGE_NAME_RE } from "../logic/engine22/knowledge/loadKnowledgeV1.js";
import { defaultReadDocs } from "../logic/engine22/waveReader/waveReaderV1.js";
import { buildSystemPrompt, buildFactsText } from "../logic/engine22/waveReader/prompt.js";
import { imageKind, ownerKeyOk, makeEngine22KnowledgeRouter } from "../routes/engine22Knowledge.js";

test("every knowledge file exists in the repo and loads", () => {
  const k = loadKnowledgeV1();
  assert.deepEqual(k.missing, []);
  for (const f of KNOWLEDGE_FILES) assert.ok(k.docs[f.key].length > 100, f.rel);
});

test("lesson #16 and example 10 are in the knowledge base", () => {
  const k = loadKnowledgeV1();
  assert.match(k.docs.lessons, /Lesson #16/);
  assert.match(k.docs.handbook, /Lesson #16/);
  assert.match(k.docs.examples, /^\| 10 \|/m);
});

test("the Wave Reader AI loads the whole knowledge base into its system prompt (no 6000-char trim)", () => {
  const d = defaultReadDocs();
  assert.ok(d.knowledge.length > 6000);
  const k = loadKnowledgeV1();
  const system = buildSystemPrompt({ waveRules: d.waveRules, knowledge: d.knowledge });
  for (const key of ["handbook", "lessons", "examples", "measuredRatios", "gradedCalls"]) {
    const tail = k.docs[key].trim().split("\n").filter((l) => l.trim()).pop();
    assert.ok(system.includes(tail), `${key} tail present`);
  }
  assert.ok(system.includes("Example 9 card")); // the tail the old trim cut off
});

test("knowledge stays out of the facts used by the invented-number check", () => {
  const facts = buildFactsText({ inputs: {}, overlay: { degrees: [] }, triggers: [] });
  assert.ok(!facts.includes("Lesson #16"));
});

test("knowledgeText labels a cut instead of cutting silently", () => {
  const t = knowledgeText({ handbook: "x".repeat(500) }, { maxChars: 100 });
  assert.match(t, /KNOWLEDGE CUT AT 100 CHARS/);
});

test("old wavereader paths are pointers to the knowledge base", () => {
  const p = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../docs/engine22/wavereader/EXAMPLES.md");
  assert.match(fs.readFileSync(p, "utf8"), /knowledge\/EXAMPLES\.md/);
});

test("picture names, kinds and owner key", () => {
  assert.ok(IMAGE_NAME_RE.test("2026-12-11_1006_abc_is_A.png"));
  assert.ok(!IMAGE_NAME_RE.test("../x.png"));
  assert.ok(!IMAGE_NAME_RE.test("abc.png"));
  assert.equal(imageKind(Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0])), "png");
  assert.equal(imageKind(Buffer.from("not an image at all")), null);
  const key = "k".repeat(32);
  assert.ok(ownerKeyOk(key, key));
  assert.ok(!ownerKeyOk(key, "short"));
  assert.ok(!ownerKeyOk(undefined, key));
  assert.ok(!ownerKeyOk("x".repeat(32), key));
});

test("upload route: key required, saves to disk, never overwrites, served back", async () => {
  const express = (await import("express")).default;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22kb-"));
  const key = "s".repeat(40);
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/v1", makeEngine22KnowledgeRouter({ env: { ENGINE22_KNOWLEDGE_IMAGES_DIR: dir, ENGINE22_KNOWLEDGE_OWNER_KEY: key } }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api/v1/engine22/knowledge`;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(32)]);
  try {
    const post = (name, headers) => fetch(`${base}/images/${name}`, { method: "POST", body: png, headers: { "content-type": "image/png", ...headers } });
    assert.equal((await post("2026-12-11_test.png", {})).status, 401);
    assert.equal((await post("bad.png", { "x-owner-key": key })).status, 400);
    assert.equal((await post("2026-12-11_test.jpg", { "x-owner-key": key })).status, 415);
    assert.equal((await post("2026-12-11_test.png", { "x-owner-key": key })).status, 200);
    assert.equal((await post("2026-12-11_test.png", { "x-owner-key": key })).status, 409);
    const got = Buffer.from(await (await fetch(`${base}/images/2026-12-11_test.png`)).arrayBuffer());
    assert.ok(got.equals(png));
    const idx = await (await fetch(base)).json();
    assert.equal(idx.images.length, 1);
    assert.deepEqual(idx.missing, []);
  } finally {
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("disk errors are answered, never thrown (Sentinel #773): images dir under a plain file", async () => {
  const express = (await import("express")).default;
  const base0 = fs.mkdtempSync(path.join(os.tmpdir(), "e22kb-bad-"));
  const plain = path.join(base0, "file");
  fs.writeFileSync(plain, "x");
  const key = "s".repeat(40);
  const app = express();
  app.use("/api/v1", makeEngine22KnowledgeRouter({ env: { ENGINE22_KNOWLEDGE_IMAGES_DIR: path.join(plain, "images"), ENGINE22_KNOWLEDGE_OWNER_KEY: key } }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api/v1/engine22/knowledge`;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(32)]);
  try {
    const r = await fetch(`${base}/images/2026-12-11_x.png`, { method: "POST", body: png, headers: { "content-type": "image/png", "x-owner-key": key } });
    assert.equal(r.status, 500);
    assert.equal((await r.json()).error, "SAVE_FAILED");
    assert.deepEqual((await (await fetch(`${base}/images`)).json()).images, []);
    assert.equal((await fetch(base)).status, 200);
  } finally {
    srv.close();
    fs.rmSync(base0, { recursive: true, force: true });
  }
});

test("no key = 401 before the body is read; too large = 413", async () => {
  const express = (await import("express")).default;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22kb-"));
  const key = "s".repeat(40);
  const app = express();
  app.use("/api/v1", makeEngine22KnowledgeRouter({ env: { ENGINE22_KNOWLEDGE_IMAGES_DIR: dir, ENGINE22_KNOWLEDGE_OWNER_KEY: key } }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api/v1/engine22/knowledge`;
  try {
    const big = Buffer.alloc(11 * 1024 * 1024);
    assert.equal((await fetch(`${base}/images/2026-12-11_big.png`, { method: "POST", body: big, headers: { "content-type": "image/png" } })).status, 401);
    assert.equal((await fetch(`${base}/images/2026-12-11_big.png`, { method: "POST", body: big, headers: { "content-type": "image/png", "x-owner-key": key } })).status, 413);
  } finally {
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("every planned picture name in IMAGES.md passes the upload name rule", () => {
  const p = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../docs/engine22/knowledge/IMAGES.md");
  const names = [...fs.readFileSync(p, "utf8").matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1]);
  assert.ok(names.length >= 5);
  for (const n of names) assert.ok(IMAGE_NAME_RE.test(n), n);
});
