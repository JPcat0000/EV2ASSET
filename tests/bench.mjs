import fs from 'node:fs';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';

const htmlPath = new URL('../index.html', import.meta.url).pathname;

function createMockEnv() {
  const storage = new Map();
  const elements = new Map();

  function makeEl(id = '') {
    const el = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      checked: false,
      disabled: false,
      style: {},
      dataset: {},
      children: [],
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach(c => this._set.add(c)); },
        remove(...cs) { cs.forEach(c => this._set.delete(c)); },
        toggle(c, f) { if (f === undefined) this._set.has(c) ? this._set.delete(c) : this._set.add(c); else f ? this._set.add(c) : this._set.delete(c); },
        contains(c) { return this._set.has(c); }
      },
      offsetWidth: 0,
      addEventListener() {},
      removeEventListener() {},
      appendChild(child) { this.children.push(child); return child; },
      querySelector(sel) { return getEl(sel); },
      querySelectorAll() { return []; },
      closest() { return null; },
      focus() {},
      click() {},
      setAttribute() {},
      getAttribute() { return null; },
      getContext() { return { clearRect() {}, drawImage() {}, strokeRect() {}, fillRect() {}, fillText() {}, measureText: () => ({ width: 0 }), getImageData: () => ({ data: new Uint8ClampedArray(4) }), putImageData() {} }; }
    };
    return el;
  }

  function getEl(sel) {
    if (!elements.has(sel)) elements.set(sel, makeEl(sel));
    return elements.get(sel);
  }

  const document = {
    title: 'AssetScan Pro',
    body: makeEl('body'),
    documentElement: makeEl('html'),
    querySelector: getEl,
    querySelectorAll: () => [],
    getElementById: (id) => getEl('#' + id),
    createElement: (tag) => makeEl(tag),
    createDocumentFragment: () => ({ children: [], appendChild(c) { this.children.push(c); return c; } }),
    addEventListener() {}
  };

  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => { storage.set(k, String(v)); },
    removeItem: (k) => { storage.delete(k); },
    clear: () => { storage.clear(); }
  };

  const sandbox = {
    console,
    Math, Date, JSON, Array, Object, Map, Set, String, Number, Boolean, RegExp, Error, Promise,
    Uint8Array, Uint8ClampedArray, TextDecoder, TextEncoder,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    navigator: { vibrate: () => {}, onLine: true, mediaDevices: {} },
    localStorage,
    document,
    URL: { createObjectURL: () => '', revokeObjectURL: () => {} },
    Blob: class Blob { constructor(p) { this.p = p; } },
    AudioContext: undefined,
    webkitAudioContext: undefined,
    indexedDB: undefined,
    addEventListener() {},
    removeEventListener() {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  return { sandbox, storage, getEl };
}

export function loadAppFromHtml(filePath = htmlPath) {
  const html = fs.readFileSync(filePath, 'utf8');
  const scriptRe = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  const { sandbox, storage, getEl } = createMockEnv();
  const ctx = vm.createContext(sandbox);

  let m;
  let idx = 0;
  while ((m = scriptRe.exec(html)) !== null) {
    idx++;
    let code = m[1];
    // Expose internal test hooks from the main app IIFE if not already exposed
    if (code.includes('function processScannedCode') && !code.includes('window.__APP_TEST__')) {
      code = code.replace(
        /init\(\);\s*\}\)\(\);/,
        `window.__APP_TEST__ = { state, getAssetList: () => assetList, getAssetByCode: () => assetByCode, getAssetByKey: () => assetByKey, normalizeCode, rebuildIndex, ensureMasterDataset, generateNextTempId, addAssetToMasterList, confirmAssetScan, getKnownLocations, evaluateAssetStatus, getStats, processScannedCode, renderAll, renderInventoryList, persist, switchTab };\n})();`
      );
    }
    try {
      vm.runInContext(code, ctx, { filename: `script_${idx}.js` });
    } catch (e) {
      // Ignore PDA script DOM-only errors if any
      if (!code.includes('jp_eda_dark_mode')) throw e;
    }
  }
  return { window: sandbox, app: sandbox.__APP_TEST__, storage, getEl };
}

function makeCsv(n) {
  const lines = ['資產編號,資產名稱／描述,資產群組,資產分類,位置,辨識文字'];
  const zones = ['1F-機房', '2F-研發部', '3F-會議室', 'B1-倉庫', '4F-行政區', '5F-實驗室'];
  const cats = ['資訊類', '儀校類', '總務類', '自動化工程類'];
  for (let i = 1; i <= n; i++) {
    const id = `AST-${String(i).padStart(6, '0')}`;
    lines.push(`${id},測試資產設備 #${i},GRP-${i % 10},${cats[i % cats.length]},${zones[i % zones.length]},SN-${100000 + i}`);
  }
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const N = 10000;
  const { window, app } = loadAppFromHtml();
  const csvText = makeCsv(N);

  // 1. CSV parse
  const csvBuf = new TextEncoder().encode(csvText).buffer;
  let t0 = performance.now();
  const parsed = await window.AssetExcelIO.parseFile({ name: 'bench.csv', arrayBuffer: async () => csvBuf });
  const tCsv = performance.now() - t0;

  // Load dataset into app
  app.state.dataset = {
    fileName: parsed.fileName,
    fileType: parsed.fileType,
    headers: parsed.headers,
    rows: parsed.rows,
    mapping: parsed.mapping,
    diagnostics: parsed.diagnostics
  };
  app.rebuildIndex();
  app.state.currentZone = '1F-機房';

  // 2. getStats() x 200
  t0 = performance.now();
  for (let i = 0; i < 200; i++) app.getStats();
  const tStats = performance.now() - t0;

  // 3. processScannedCode() x 200 (on Scan tab, realistic rapid barcode scanning)
  t0 = performance.now();
  for (let i = 1; i <= 200; i++) {
    app.processScannedCode(`AST-${String(i).padStart(6, '0')}`, 'QR Code');
  }
  const tScan = performance.now() - t0;

  // 4. addAssetToMasterList() x 50
  t0 = performance.now();
  for (let i = 1; i <= 50; i++) {
    app.addAssetToMasterList({
      rawId: `NEW-${String(i).padStart(4, '0')}`,
      name: `現場新增設備 ${i}`,
      location: '1F-機房',
      skipCloudSync: true
    });
  }
  const tAdd = performance.now() - t0;

  // 5. renderInventoryList() x 20 (on List tab)
  app.switchTab('list');
  t0 = performance.now();
  for (let i = 0; i < 20; i++) {
    app.renderInventoryList();
  }
  const tList = performance.now() - t0;

  const lines = fs.readFileSync(htmlPath, 'utf8').split('\n').length;
  console.log(JSON.stringify({
    lines,
    N,
    csvParse_ms: +tCsv.toFixed(2),
    getStats_200x_ms: +tStats.toFixed(2),
    scan_200x_ms: +tScan.toFixed(2),
    addAsset_50x_ms: +tAdd.toFixed(2),
    renderList_20x_ms: +tList.toFixed(2),
    totalHotPath_ms: +(tStats + tScan + tAdd + tList).toFixed(2)
  }, null, 2));
}
