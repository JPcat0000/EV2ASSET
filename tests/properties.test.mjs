import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAppFromHtml } from './bench.mjs';

// Deterministic PRNG (Mulberry32) for reproducible property-based testing
function makeRng(seed = 20261219) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick(rng, arr) {
  return arr[randInt(rng, 0, arr.length - 1)];
}

function setupDataset(app, rows, headers = ['資產編號', '資產名稱／描述', '資產群組', '資產分類', '位置', '辨識文字']) {
  app.state.dataset = {
    fileName: 'test.csv',
    fileType: 'csv',
    headers,
    rows: rows.map(r => [...r]),
    mapping: { idCol: 0, nameCol: 1, groupCol: 2, categoryCol: 3, locationCol: 4, noteCol: 5 },
    diagnostics: { sciCount: 0, emptyCount: 0, dupCount: 0, samples: [] }
  };
  app.state.scans = {};
  app.state.unknownScans = {};
  app.state.customZones = [];
  app.rebuildIndex();
}

// ============================================================================
// P1: Inventory Partition Conservation (Formally Proven)
// ============================================================================
test('P1 [Invariant]: stats partition conservation holds across 100 random operation traces', () => {
  const rng = makeRng(101);
  const zones = ['', '1F-機房', '2F-研發', '3F-會議室'];

  for (let trial = 0; trial < 100; trial++) {
    const { app } = loadAppFromHtml();
    const n = randInt(rng, 1, 25);
    const rows = Array.from({ length: n }, (_, i) => [
      `ID-${i + 1}`, `Asset ${i + 1}`, 'G1', '資訊類', pick(rng, zones), ''
    ]);
    setupDataset(app, rows);

    const ops = randInt(rng, 5, 30);
    for (let op = 0; op < ops; op++) {
      app.state.currentZone = pick(rng, zones);
      const r = rng();
      if (r < 0.6) {
        // Scan existing asset
        app.processScannedCode(`ID-${randInt(rng, 1, n)}`, 'QR');
      } else if (r < 0.85) {
        // Scan unknown asset
        app.processScannedCode(`UNK-${randInt(rng, 1, 10)}`, 'QR');
      } else {
        // Add new asset
        app.addAssetToMasterList({
          rawId: `NEW-${trial}-${op}`,
          name: 'New',
          location: pick(rng, zones),
          skipCloudSync: true
        });
      }

      const s = app.getStats();
      assert.equal(s.total, app.getAssetList().length, 'total === assetList.length');
      assert.equal(s.scanned + s.missing, s.total, 'scanned + missing === total');
      assert.ok(0 <= s.mismatch && s.mismatch <= s.issueCount, '0 <= mismatch <= issueCount');
      assert.ok(s.issueCount <= s.scanned && s.scanned <= s.total, 'issueCount <= scanned <= total');
      assert.equal(s.totalIssues, s.issueCount + s.unknownCount, 'totalIssues === issueCount + unknownCount');
    }
  }
});

// ============================================================================
// P2: Scan Idempotency (Formally Proven)
// ============================================================================
test('P2 [Invariant]: scanning the same code twice is idempotent for stats and scannedAt', () => {
  const rng = makeRng(202);
  const { app } = loadAppFromHtml();
  setupDataset(app, [
    ['A-001', 'Laptop', 'G', 'IT', '1F', ''],
    ['A-002', 'Monitor', 'G', 'IT', '2F', '']
  ]);

  for (let i = 0; i < 50; i++) {
    app.state.currentZone = pick(rng, ['', '1F', '2F', '3F']);
    const code = pick(rng, ['A-001', 'a-001', '  A-002  ', 'UNKNOWN-99']);
    app.processScannedCode(code, 'QR');
    const before = app.getStats();
    const scansSnap = JSON.stringify(app.state.scans);
    const unkSnap = JSON.stringify(app.state.unknownScans);

    app.processScannedCode(code, 'QR');
    const after = app.getStats();
    assert.deepEqual(after, before);
    assert.equal(JSON.stringify(app.state.scans), scansSnap);
    assert.equal(JSON.stringify(app.state.unknownScans), unkSnap);
  }
});

// ============================================================================
// P3: Unknown-to-Master Promotion Conservation (Formally Proven)
// ============================================================================
test('P3 [Invariant]: promoting an unknown scan decreases unknownCount by 1 and increases total & scanned by 1', () => {
  const rng = makeRng(303);
  for (let i = 0; i < 40; i++) {
    const { app } = loadAppFromHtml();
    setupDataset(app, [['BASE-1', 'Base', '', '', '1F', '']]);
    const code = `PROMO-${i}-${randInt(rng, 100, 999)}`;
    app.processScannedCode(code, 'QR');
    const before = app.getStats();
    assert.equal(before.unknownCount, 1);

    app.addAssetToMasterList({ rawId: code, name: 'Promoted', location: '1F', skipCloudSync: true });
    const after = app.getStats();
    assert.equal(after.unknownCount, before.unknownCount - 1);
    assert.equal(after.total, before.total + 1);
    assert.equal(after.scanned, before.scanned + 1);
  }
});

// ============================================================================
// P4: Zone Mismatch Classification (Formally Proven)
// ============================================================================
test('P4 [Invariant]: locationMismatch iff both actualLocation and expectedLocation are non-empty and unequal', () => {
  const zones = ['', '1F', '2F', '3F'];
  for (const exp of zones) {
    for (const cur of zones) {
      const { app } = loadAppFromHtml();
      setupDataset(app, [['Z-1', 'Item', '', '', exp, '']]);
      app.state.currentZone = cur;
      app.processScannedCode('Z-1', 'QR');
      const st = app.evaluateAssetStatus(app.getAssetList()[0]);
      const expectedMismatch = Boolean(exp && cur && exp !== cur);
      assert.equal(st.locationMismatch, expectedMismatch, `exp=${exp}, cur=${cur}`);
      assert.equal(st.hasIssue, expectedMismatch);
    }
  }
});

// ============================================================================
// P5: CSV Parsing & 12-Digit ID Preservation (Property Test)
// ============================================================================
test('P5 [Invariant]: CSV parse preserves 12-digit IDs, quotes, commas, and CJK without scientific notation', async () => {
  const { window } = loadAppFromHtml();
  const cases = [
    ['151100000001', '筆記型電腦, "Pro" 14"', '1F-機房'],
    ['000012345678', '高壓電表', 'B1-倉庫'],
    ['AST-99', '含換行\n描述', '2F']
  ];
  const csv = [
    '資產編號,資產名稱／描述,位置',
    ...cases.map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(','))
  ].join('\r\n');
  const buf = new TextEncoder().encode('\uFEFF' + csv).buffer;
  const parsed = await window.AssetExcelIO.parseFile({ name: 'prop.csv', arrayBuffer: async () => buf });
  assert.deepEqual(JSON.parse(JSON.stringify(parsed.rows)), cases);
});

// ============================================================================
// P6 [COUNTEREXAMPLE #1]: Duplicate Master IDs must all be reachable by scanning
// ============================================================================
test('P6 [Counterexample #1]: duplicate IDs in master list should all be scannable', () => {
  const { app } = loadAppFromHtml();
  setupDataset(app, [
    ['DUP-001', 'Laptop #1', '', '', '1F', ''],
    ['DUP-001', 'Laptop #2', '', '', '1F', '']
  ]);
  app.processScannedCode('DUP-001', 'QR');
  app.processScannedCode('DUP-001', 'QR');
  assert.equal(app.getStats().scanned, 2, 'Second row with duplicate ID DUP-001 was unreachable!');
});

// ============================================================================
// P7 [COUNTEREXAMPLE #2]: Toggling normalizeCode must not silently drop scans
// ============================================================================
test('P7 [Counterexample #2]: toggling settings.normalizeCode preserves scanned count', () => {
  const { app } = loadAppFromHtml();
  app.state.settings.normalizeCode = true;
  setupDataset(app, [['ab-001', 'Mixed Case Asset', '', '', '1F', '']]);
  app.processScannedCode('ab-001', 'QR');
  assert.equal(app.getStats().scanned, 1);

  app.state.settings.normalizeCode = false;
  app.rebuildIndex();
  assert.equal(app.getStats().scanned, 1, 'Toggling normalizeCode silently orphaned the scan record!');
});

// ============================================================================
// P8 [COUNTEREXAMPLE #3]: addAssetToMasterList trims location before customZones
// ============================================================================
test('P8 [Counterexample #3]: addAssetToMasterList with padded location does not duplicate zones', () => {
  const { app } = loadAppFromHtml();
  setupDataset(app, [['A-1', 'Item 1', '', '', 'Room A', '']]);
  app.addAssetToMasterList({ rawId: 'A-2', name: 'Item 2', location: '  Room A  ', skipCloudSync: true });
  const locs = app.getKnownLocations();
  assert.deepEqual(locs, ['Room A'], `Untrimmed location leaked into customZones: ${JSON.stringify(locs)}`);
});

// ============================================================================
// P9 [COUNTEREXAMPLE #4]: generateNextTempId never collides even near MAX_SAFE_INTEGER
// ============================================================================
test('P9 [Counterexample #4]: generateNextTempId produces a fresh ID even with huge TMP numbers', () => {
  const { app } = loadAppFromHtml();
  setupDataset(app, [['TMP-9007199254740992', 'Huge Temp', '', '', '1F', '']]);
  const nextId = app.generateNextTempId();
  assert.ok(!app.getAssetByCode().has(app.normalizeCode(nextId)), `generateNextTempId collided with existing ID: ${nextId}`);
});

test('P10 [Feature]: split create (markScanned:false) leaves asset unscanned until confirmAssetScan, and normalizes full-width ASCII', () => {
  const { app } = loadAppFromHtml();
  setupDataset(app, [['BASE-1', 'Base', '', '', '1F', '']]);
  const added = app.addAssetToMasterList({ rawId: 'ＡＳＴ－９９９', name: 'New', location: '1F', skipCloudSync: true, markScanned: false });
  assert.equal(added.id, 'AST-999');
  let st = app.getStats();
  assert.equal(st.total, 2);
  assert.equal(st.scanned, 0);
  assert.equal(st.missing, 2);

  app.confirmAssetScan(added.key);
  st = app.getStats();
  assert.equal(st.scanned, 1);
  assert.equal(st.missing, 1);
});
