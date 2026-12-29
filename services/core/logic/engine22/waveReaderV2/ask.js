// Engine 22 Wave Reader V2: the paid call to the model. The rulebook is the same every read, so it is sent as a cached block (one hour): the next
// reads pay a small part of it. Prices come from the one price list (routes/engine3ChartReader.js); the cache shares are below.
import {PRICES} from "../../../routes/engine3ChartReader.js";

/** Share of the input price: writing the one-hour cache, and reading it. A model that is not on the price list is counted at the
 *  dearest price there, never at a cheaper one. */
const CACHE = {write: 2, read: {"claude-sonnet-5-5": 0.05}, readElse: 0.1};
export function costOf(model, u = {}) {
  const [input, output] = PRICES[model] ?? Object.values(PRICES).reduce((a, b) => (b[1] > a[1] ? b : a)), read = CACHE.read[model] ?? CACHE.readElse;
  return ((u.input_tokens ?? 0) * input + (u.cache_creation_input_tokens ?? 0) * input * CACHE.write + (u.cache_read_input_tokens ?? 0) * input * read + (u.output_tokens ?? 0) * output) / 1e6;
}
const MOST_OUT = 16000;

/** ask({system, text, images}) -> {text, usd, model, usage}. A failed call throws with err.usd = what it may have cost, so it counts for the daily limit. */
export function makeAsk({apiKey, model, effort = "high", timeoutMs = 240000, fetchImpl = globalThis.fetch}) {
  return async ({system, text, images = []}) => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeoutMs);
    const guess = out => costOf(model, {cache_creation_input_tokens: Math.round(system.length / 4), input_tokens: Math.round(text.length / 4) + 1600 * images.length, output_tokens: out});
    const fail = (message, out) => Object.assign(new Error(message), {usd: guess(out)});
    try {
      const r = await fetchImpl("https://api.anthropic.com/v1/messages", {method: "POST", signal: stop.signal, headers: {"content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01"},
        body: JSON.stringify({model, max_tokens: MOST_OUT, output_config: {effort}, system: [{type: "text", text: system, cache_control: {type: "ephemeral", ttl: "1h"}}],
          messages: [{role: "user", content: [...images.map(b => ({type: "image", source: {type: "base64", media_type: "image/png", data: b.toString("base64")}})), {type: "text", text}]}]})});
      const body = await r.json().catch(() => null);
      if (!r.ok) throw fail(`the model said no (${r.status}${body?.error?.type ? `, ${body.error.type}` : ""})`, 0);
      if (!body) throw fail("the model's answer could not be read", MOST_OUT);
      const used = body.model ?? model;
      return {text: (body.content ?? []).filter(c => c.type === "text").map(c => c.text).join("\n"), usd: body.usage ? costOf(PRICES[used] ? used : model, body.usage) : guess(MOST_OUT), model: used, usage: body.usage ?? {}};
    } catch (err) {
      if (err?.usd !== undefined) throw err;
      throw stop.signal.aborted ? fail(`the model took longer than ${Math.round(timeoutMs / 1000)} seconds`, MOST_OUT) : fail(`the model could not be reached (${String(err?.message ?? err).slice(0, 120)})`, MOST_OUT);
    } finally { clearTimeout(timer); }
  };
}
