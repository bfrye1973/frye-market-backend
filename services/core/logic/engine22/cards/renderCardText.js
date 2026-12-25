// Engine 22 wave cards: the plain text of a card, one layout for all six (rule 10), written from the card's own numbers.
// It only describes the wave. It never tells anyone to trade.
import {ownLineWords} from "./ownLine.js";
import {DEGREE_NAMES, isKnownToReaders, money, waveText} from "./waveNames.js";
const azHm = utc => (utc ? new Date(Date.parse(utc) - 7 * 3600000).toISOString().slice(5, 16).replace("T", " ") : "");
const at = p => (p?.ms != null ? ` (${new Date(p.ms - 7 * 3600000).toISOString().slice(5, p.exact ? 16 : 10).replace("T", " ")} AZ)` : "");
const gap = x => (x.pointsAway === null || x.pointsAway === undefined ? "" : `, ${money(x.pointsAway)} points away`);
const close = l => `a 10-minute candle closes ${l.side.toLowerCase()} ${money(l.price)}${gap(l)}`;
/** 5 -> "WAVE 5", B -> "B", Y of a double three -> "WAVE Y (W-X-Y)", c of a triangle -> "LEG c (a-b-c-d-e)". */
const title = (wave, pattern) => (isKnownToReaders(pattern) ? `${/^\d$/.test(wave) ? "WAVE " : ""}${wave}` : `${waveText(wave).replace(/^the second wave/, "SECOND WAVE").replace(/^wave/, "WAVE").replace(/^leg/, "LEG")} (${pattern})`);
function wavePart(c) {
  const out = [];
  if (c.pattern !== "1-5" && c.correction) out.push(`Shape: ${c.shape}`);
  if (c.status === "DONE" || c.end) out.push(`Went from ${money(c.start.price)} to ${money(c.end.price)}${at(c.end)}`);
  else out.push(`Started at ${money(c.start.price)}${at(c.start)}`);
  if (c.possibleEnd) out.push(`Possible end: ${money(c.possibleEnd.price)}${at({...c.possibleEnd, exact: true})}. ${c.possibleEnd.passed ? "Price went past it, so the wave is still running." : "Not confirmed."}`);
  if (c.levels.length) {
    out.push(`Boxes, measured on ${c.ruler.name}, ${money(c.ruler.points)} points (${money(c.ruler.from)} to ${money(c.ruler.to)}):`);
    for (const l of c.levels) out.push(`  ${l.ratio.toFixed(3)}  ${money(l.price)}${
      [l.touched ? `GREEN ${azHm(l.touch.atUtc)}` : null, l.notAllowed ? `NOT ALLOWED, ${l.notAllowedBecause}` : null, l.oftenEnds ? "often ends here (a guide)" : null, l.zone?.text ?? null, ...l.linesUpWith.map(x => x.text)].filter(Boolean).map(s => `  ${s}`).join("")}`);
    out.push(c.nextBox ? `Next box: ${money(c.nextBox.price)}${gap(c.nextBox)}` : "All boxes are touched.");
    if (!c.checkedSince.wholeWave) out.push(c.checkedSince.fromUtc ? `Touches checked since ${azHm(c.checkedSince.fromUtc)} AZ, not from the start of the wave.` : "No candles since this wave started yet.");
  } else if (c.running?.wave === "1") out.push("No boxes while wave 1 is running.");
  for (const h of c.checkedSince.holes) out.push(`NOT CHECKED: ${h.candles} candle${h.candles === 1 ? " is" : "s are"} missing between ${azHm(h.fromUtc)} and ${azHm(h.toUtc)} AZ. A close past the wrong-if line could be hiding there.`);
  out.push(`Wrong if: ${close(c.wrongIf)}`);
  for (const l of c.ownLines) out.push(ownLineWords(l, money));
  if (c.flatOnly?.open && !c.flatOnly.own) out.push(`Past its start ${money(c.flatOnly.start.price)} it is still good only as ${c.flatOnly.as}${gap(c.flatOnly.start)}`);
  if (c.limit) out.push(`Also breaks if: ${close(c.limit)} (${c.limit.what})`);
  if (c.bookLimit) out.push(`The book warns if: ${close(c.bookLimit)} (${c.bookLimit.what}). It does not break Brian's count.`);
  if (c.expectedNext) out.push(`Next: ${waveText(c.expectedNext.wave)} ${c.expectedNext.direction}`);
  return out;
}
const brokePart = b => `This count broke before: 10-minute close ${money(b.close)} ${b.side.toLowerCase()} ${money(b.price)} at ${azHm(b.closeAtUtc)} AZ. ${b.inside ? "Brian gave the smaller wave another line, or counted it again" : "Brian counted it again"}.`;
const provenPart = p => `Price proved this count: idea ${p.rank}, 10-minute close ${money(p.close)} ${p.line.side.toLowerCase()} ${money(p.line.price)} at ${azHm(p.atUtc)} AZ.`;
export function renderCardText(c) {
  const name = DEGREE_NAMES[c.degree].toUpperCase(), belongs = c.parent ? `Part of ${DEGREE_NAMES[c.parent.degree] ?? c.parent.degree} ${waveText(c.parent.wave)}. ` : "",
    by = c.madeBy ? `Counted by ${c.madeBy === "bot" ? "the bot" : "Brian"}.` : "";
  const out = [];
  if (c.status === "PROBLEM") out.push(name, c.problem.text + (c.problem.detail ? ` (${c.problem.detail})` : ""), "No boxes until this is fixed.");
  else if (c.status === "NO_COUNT") out.push(name, "No count yet. No boxes.");
  else if (c.status === "RUNNING" || c.status === "DONE") out.push(`${name} ${title(c.wave, c.pattern)} ${c.direction}${c.status === "DONE" ? " DONE" : ""}`, `${belongs}${by}`,
    ...(c.provenByPrice ? [provenPart(c.provenByPrice)] : []), ...(c.brokeBefore ? [brokePart(c.brokeBefore)] : []), ...wavePart(c));
  else {
    const b = c.broken;
    if (c.idea) out.push(`${name} ${title(c.wave, c.pattern)} ${c.direction}: NOT PROVEN`,
      `Idea ${c.idea.rank}: ${c.idea.name}`, `Proven if: ${close(c.idea.proveLine)}`, `Dead if: ${close(c.idea.killLine)}`, ...wavePart(c));
    else out.push(`${name}: COUNT BROKEN`);
    if (b.line === "BIGGER_WAVE") out.push(`The old count went with Micro, the bigger wave, which broke: 10-minute close ${money(b.close)} ${b.side.toLowerCase()} ${money(b.price)} at ${azHm(b.closeAtUtc)} AZ.`);
    else out.push(`The old count broke: ${/^[ABC]$/.test(b.wave) ? b.wave : waveText(b.wave)} ${b.direction}, 10-minute close ${money(b.close)} ${b.side.toLowerCase()} ${money(b.price)} at ${azHm(b.closeAtUtc)} AZ.`);
    if (c.ideas?.allDead) out.push("Every idea is dead.");
    if (!c.idea) out.push(`No boxes. Waiting for ${c.waitingFor}.`);
  }
  if (c.smallWaves?.some(x => x.seen === null)) out.push(`Small waves not checked: ${c.smallWaves.filter(x => x.seen === null).map(x => waveText(x.wave)).join(", ")}.`);
  for (const w of c.warnings ?? []) out.push(`Warning: ${w}`);
  out.push(...(c.lookFor ?? []));
  if (c.checkBiggerWave) out.push(c.checkBiggerWave.text);
  for (const q of c.checkThisWave ?? []) out.push(q.text);
  if (c.levels?.length && c.zonesAvailable === false) out.push("Zones not available.");
  if (c.asOf?.note) out.push(`Note: ${c.asOf.note}.`);
  return out.join("\n");
}
