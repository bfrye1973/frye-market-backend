// Engine 11 history v2 — verify an installed page folder against the pinned dataset.
// Every page hash, cursor chain, row contract and total is checked. Any mismatch fails closed.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { FOLDER, FRAMES } from './build.js';

const sha = b => createHash('sha256').update(b).digest('hex');

export async function verifyPages(dir, pins) {
  const catalogBytes = await readFile(path.join(dir, FOLDER + '-catalog.json'));
  if (pins.catalogSha256 && sha(catalogBytes) !== pins.catalogSha256) throw Error('ENGINE11_V2_CATALOG_HASH');
  const catalog = JSON.parse(catalogBytes);
  if (catalog.folder !== FOLDER || catalog.datasetVersion !== pins.datasetVersion || catalog.priceBasisVersion !== pins.priceBasisVersion ||
      catalog.asOf !== pins.asOf || catalog.researchOnly !== true || catalog.structuralEligible !== false || catalog.executionPriceAuthority !== false)
    throw Error('ENGINE11_V2_CATALOG_IDENTITY');
  let rows = 0, pages = 0;
  for (const frame of FRAMES) {
    const group = catalog.frames?.[frame];
    if (!group || !Array.isArray(group.pages) || group.rows !== pins.frameRows[frame] || group.rowVectorSha256 !== pins.frameRowVectorSha256[frame])
      throw Error('ENGINE11_V2_FRAME_PIN_' + frame);
    let cursor = null, sum = 0, prior = null;
    const vector = createHash('sha256');
    for (const entry of group.pages) {
      if (entry.requestCursor !== cursor || !/^[a-zA-Z0-9_-]+\.json$/.test(entry.name)) throw Error('ENGINE11_V2_CURSOR_CHAIN_' + frame);
      const bytes = await readFile(path.join(dir, entry.name));
      if (sha(bytes) !== entry.sha256) throw Error('ENGINE11_V2_PAGE_HASH_' + frame);
      const p = JSON.parse(bytes);
      if (p.datasetVersion !== pins.datasetVersion || p.priceBasisVersion !== pins.priceBasisVersion || p.frame !== frame || p.direction !== 'DESC' ||
          p.requestCursor !== entry.requestCursor || p.nextCursor !== entry.nextCursor || p.researchOnly !== true || p.structuralEligible !== false ||
          p.executionPriceAuthority !== false || !Array.isArray(p.rows) || p.rows.length !== entry.rows || p.rows.length > 1000 || p.rows.length === 0)
        throw Error('ENGINE11_V2_PAGE_CONTRACT_' + frame);
      for (const r of p.rows) {
        const key = String(r.timestampNs).padStart(20, '0');
        if (r.frame !== frame || r.priceBasisVersion !== pins.priceBasisVersion || r.structuralEligible !== false || r.executionPriceAuthority !== false ||
            r.adjustment !== 0 || typeof r.researchCandleId !== 'string' || !Number.isFinite(Date.parse(r.timestampUtc)) ||
            !r.prices || !['open', 'high', 'low', 'close'].every(k => Number.isFinite(r.prices[k])) || (prior !== null && key >= prior))
          throw Error('ENGINE11_V2_ROW_CONTRACT_' + frame);
        prior = key;
        // Independent content check: rebuild the builder's original row (before page fields were added),
        // recompute the candle id and feed the pinned per-frame row-vector digest.
        const { researchCandleId, priceBasisVersion: _b, structuralEligible: _s, executionPriceAuthority: _e, ...original } = r;
        const id = 'engine11-v2:' + sha(JSON.stringify([frame, original.timestampNs, original.sourceContract, original.prices.open, original.prices.high,
          original.prices.low, original.prices.close, original.volume, original.sourceSessionLabel, original.settlementPrice]));
        if (researchCandleId !== id) throw Error('ENGINE11_V2_CANDLE_ID_' + frame);
        vector.update(JSON.stringify(original) + '\n');
      }
      sum += p.rows.length; pages++; cursor = p.nextCursor;
    }
    if (sum !== group.rows || cursor !== null) throw Error('ENGINE11_V2_FRAME_TERMINAL_' + frame);
    if (vector.digest('hex') !== pins.frameRowVectorSha256[frame]) throw Error('ENGINE11_V2_ROW_VECTOR_' + frame);
    rows += sum;
  }
  if (rows !== pins.totalRows || pages !== pins.pageCount) throw Error('ENGINE11_V2_TOTALS_' + rows + '_' + pages);
  return { datasetVersion: catalog.datasetVersion, priceBasisVersion: catalog.priceBasisVersion, totalRows: rows, pages };
}
