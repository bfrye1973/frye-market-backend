// Engine 11 history v2 — ES contract calendar.
// One roll rule for history and LIVE: the switch is the Sunday 17:00 America/Chicago
// before the Monday that is 4 days before the contract's third Friday
// (identical to the original Engine 11 builders, `candidateSwitchUtc`).
// Research only: no trading authority, no order routing.

const MONTHS = Object.freeze({ H: 3, M: 6, U: 9, Z: 12 });
const LETTERS = ['H', 'M', 'U', 'Z'];
const DAY = 86400000;

export function thirdFridayUtc(year, month) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return Date.UTC(year, month - 1, 1 + ((5 - first + 7) % 7) + 14);
}

/** Monday roll label, YYYY-MM-DD (third Friday minus 4 days). */
export function rollLabel(year, month) {
  return new Date(thirdFridayUtc(year, month) - 4 * DAY).toISOString().slice(0, 10);
}

/** Switch instant (ISO) for a Monday roll label: previous day 17:00 America/Chicago. */
export function switchUtcForLabel(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      new Date(date + 'T00:00Z').toISOString().slice(0, 10) !== date) throw Error('INVALID_ROLL_DATE');
  const prev = new Date(Date.parse(date + 'T00:00Z') - DAY).toISOString().slice(0, 10);
  const target = Date.parse(prev + 'T17:00Z');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(target)).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return new Date(target + (target - shown)).toISOString();
}

/** Contract object from a full id like 'ESH2027'. Year is explicit, never guessed from one digit. */
export function contract(full) {
  const m = /^ES([HMUZ])(\d{4})$/.exec(String(full));
  if (!m) throw Error('INVALID_CONTRACT_' + full);
  const letter = m[1], year = Number(m[2]), month = MONTHS[letter];
  if (year < 2019 || year > 2099) throw Error('CONTRACT_YEAR_OUT_OF_RANGE_' + full);
  return Object.freeze({ full, letter, year, month, ticker: 'ES' + letter + String(year).slice(-1) });
}

export function nextContract(full) {
  const c = contract(full), i = LETTERS.indexOf(c.letter);
  return i === 3 ? 'ESH' + (c.year + 1) : 'ES' + LETTERS[i + 1] + c.year;
}

export function previousContract(full) {
  const c = contract(full), i = LETTERS.indexOf(c.letter);
  return i === 0 ? 'ESZ' + (c.year - 1) : 'ES' + LETTERS[i - 1] + c.year;
}

/** Switch instant (ms) at which `full` stops being the selected contract. */
export function switchOutMs(full) {
  const c = contract(full);
  return Date.parse(switchUtcForLabel(rollLabel(c.year, c.month)));
}

/** Switch instant (ms) at which `full` becomes the selected contract. */
export function switchInMs(full) {
  return switchOutMs(previousContract(full));
}

/** Contract selected at instant `ms` under the calendar rule. */
export function selectedContractAt(ms) {
  const d = new Date(ms);
  let full = 'ESH' + (d.getUTCFullYear() - 1);
  for (let i = 0; i < 12 && switchOutMs(full) <= ms; i++) full = nextContract(full);
  return full;
}

/** Contracts in chronological order between two full ids, inclusive. */
export function contractRange(first, last) {
  const out = [];
  for (let c = first; ; c = nextContract(c)) {
    out.push(c);
    if (c === last) return out;
    if (out.length > 200) throw Error('CONTRACT_RANGE_TOO_LONG');
  }
}

/** Roll transitions (old -> next) whose switch instant lies in [fromMs, toMs). */
export function transitionsBetween(fromMs, toMs) {
  const out = [];
  let c = selectedContractAt(fromMs);
  for (let i = 0; i < 200; i++) {
    const sw = switchOutMs(c);
    if (sw >= toMs) break;
    if (sw >= fromMs) out.push({ old: c, next: nextContract(c), effectiveUtc: new Date(sw).toISOString(), effectiveMs: sw });
    c = nextContract(c);
  }
  return out;
}
