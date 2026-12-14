// Engine 11 history — pinned dataset (v3, Dec 13 2026, ESZ6 -> ESH7 roll).
// Same builder and rules as v2; asOf moved to the weekend close after the last ESZ2026 session (Fri Dec 11).
// All 768,364 v2 rows are byte-identical in v3; 2,219 rows were added (Dec 4 close -> Dec 11 close).
// A rebuild on Render must reproduce these values exactly or it is not installed.
// Changing a pin is a new dataset version and needs owner approval (owner OK Dec 13 2026).
export const ENGINE11_V2_PINS = Object.freeze({
  datasetVersion: 'research-dataset:b9cf0eb43cb1e1b324e6e20db0671fb8b8eca6368f9881ba229ffb203ac14a7d',
  priceBasisVersion: 'price-basis:5e3c36ed524aabbf8e73011cdcc705bbd6740728de4a6ccc5689f1f0de8c9b5c',
  asOf: '2026-12-13T00:00:00.000Z',
  catalogSha256: 'f8e74203903230e7df5305807fe0da090108538bcae1151a0f399db58d014b25',
  totalRows: 770583,
  pageCount: 775,
  frameRows: Object.freeze({ '5m': 479195, '10m': 239809, '1h': 40044, '4h': 9479, '1d': 1675, '1w': 327, '1mo': 54 }),
  frameRowVectorSha256: Object.freeze({
    '5m': '8dd831bc563d7f879ef3061fa73fa709fa25048e70abf020631bb582dff5625e',
    '10m': 'cc730fe81133243bae553e056f508525ee1a9d4f2e83f3182623b819181d77a8',
    '1h': '7b6cd91f9ec185688641eece1523fb21b799f7dd7f716b316aa0313ab5c69560',
    '4h': '432a0018a793140f97433a6e53a46bb777794736f47f004f563e390f178300ee',
    '1d': '3786d7ddfa03b9900036d960307a6225d3628e9b88feffdb45bb440c1a254a5d',
    '1w': '5f26c89d813b4ad099e3989ca652af787dc183e15f7aa5b31a0613d8fb8a9029',
    '1mo': '381808cffcbd93a7949c94458766acfa3880efbd1309cad99570877b9f0a9d8a',
  }),
});
