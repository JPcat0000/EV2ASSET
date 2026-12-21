# JPAssetScan Pro (EV2ASSET) — Product & Technical Specification

- **版本**：v2.0（1,322 行單檔 Web App + 77 KB Android WebView APK）
- **線上網址**：https://jpcat0000.github.io/EV2ASSET/
- **Android APK**：https://jpcat0000.github.io/EV2ASSET/JPAssetScan-Pro.apk
- **原始碼倉庫**：https://github.com/JPcat0000/EV2ASSET

---

## 1. 產品定位與目標

**JPAssetScan Pro** 是一款免安裝後端、支援離線作業與 SharePoint Excel 雙向同步的行動資產盤點工具，專為手機＋USB/藍牙條碼槍的現場盤點流程設計。

---

## 2. 介面架構（UI Layout Spec）

### 2.1 頂部區域（由上而下）
1. **標題列（`.top-bar`）**：顯示 App 名稱、資料來源狀態、即時盤點進度（`已盤 / 總數`）與設定按鈕。
2. **PDA 工具列（`#jp-pda-hud`）**：EDA 暗色模式切換、PDA 補光、PDA 音效／震動回饋狀態。
3. **獨立收合細條（`#toggleHeaderBtn`）**：位於分頁列正上方（不屬於 `.top-tab-bar`），點擊 `▲ / ▼` 可一鍵收合／展開上述標題列與 PDA 列，不影響當前分頁。
4. **頂部 6 分頁導覽列（`.top-tab-bar`）**：純 2 字文字、6 等寬欄位、無底部導覽列：
   - **`條碼`**（預設分頁）：1D / QR 條碼即時鏡頭掃描
   - **`掃槍`**：USB / 藍牙 HID 條碼槍專頁（支援全域自動切頁）
   - **`物件`**：即時相機預覽＋物件去背與視覺特徵比對
   - **`文字`**：即時相機預覽＋OCR 銘牌文字辨識
   - **`清單`**：盤點清單（右上角 7px 小紅點提示異常／未建檔，不換行）
   - **`資料`**：Excel/CSV 匯入匯出、SharePoint Power Automate 同步、清除與設定

### 2.2 掃描工作區（`#viewScan`，共用 `條碼 / 掃槍 / 物件 / 文字`）
- **盤點區選擇列（`.zone-bar`）**：選擇目前盤點位置、新增自訂位置、`▲ / ▼` 收合高頻操作列。
- **可收合高頻操作列（`#topActionBar`）**：所有高頻按鈕置於畫面上方，依分頁自動切換顯示：
  - `條碼`：`開相機 / 關相機`、`變焦 (1x)`、`1D+QR`、`自動`、`拍照`
  - `掃槍`：`鍵盤`（切換軟鍵盤）、`比對`
  - `物件`：`開相機 / 關相機`、`變焦`、`拍攝辨識`、`選相簿`
  - `文字`：`開相機 / 關相機`、`變焦`、`拍攝辨識`、`選相簿`
- **橫向 `16:9` 相機預覽框（`#cameraStage`）**：
  - 固定 `aspect-ratio: 16 / 9`，預設不開啟相機。
  - `條碼 / 物件 / 文字` 共用同一 `<video>` 串流，切換免重複授權。
- **連續掃描卡片流（`#resultDock` / `#resultFeedList`）**：
  - 每次掃描將新卡片插入**最上方**（最多保留 100 張），並附 **`清除卡片`** 按鈕（只清畫面、不刪盤點紀錄）。
  - 每張卡片**按鈕置頂**、內容靠上緊湊對齊，暗色模式 5 種狀態皆為高對比深底亮字。

---

## 3. 核心功能規格

### 3.1 USB / 藍牙 HID 條碼槍
- 輸入框預設 `inputmode="none"`，聚焦可接收掃碼槍輸入但不彈出軟鍵盤；按 `鍵盤` 才切回 `inputmode="text"`。
- 全域 `keydown` 監聽：偵測快速連續字元（< 90ms 間隔、≥ 3 字元）＋ `Enter`，自動切換至 `掃槍` 分頁並執行 `processScannedCode(code, 'USB掃碼槍')`。
- 所有掃描與建檔路徑皆經 `toHalfWidthAscii()` 轉為半形英數。

### 3.2 新建資產與確認盤點分離
- 掃到未建檔條碼時，卡片顯示 `＋ 建立資產`。
- 新增視窗提供兩顆獨立按鈕：
  1. **`建立資產`**：呼叫 `addAssetToMasterList({ ..., markScanned: false })`，僅寫入主表（`total + 1, missing + 1`，狀態為「未盤到」）。
  2. **`確認盤點`**：呼叫 `confirmAssetScan(key)`，正式標記為「已盤到」（`scanned + 1, missing - 1`）並觸發雲端同步。

### 3.3 離線儲存與 SharePoint 同步
- **本機儲存**：`LocalStorageProvider`（150ms 防抖批次寫入，`pagehide`/`beforeunload` 強制落盤）＋ `IndexedDB`（`AssetPhotoStore` 存放物件去背照與視覺特徵向量）。
- **雲端同步（`PowerAutomateProvider`）**：
  - Flow 1（讀取）：`POST`（或 405 fallback `GET`）讀取 SharePoint Excel 表格列，還原主表、已盤紀錄與視覺特徵向量。
  - Flow 2（寫回）：單筆更新／新增列，網路中斷時保留於離線 `syncQueue`，恢復連線後可一鍵補送。

---

## 4. 系統架構與模組清單

單一 [index.html](file:///home/antigravity/JPcat0000/EV2ASSET/index.html) 內含 9 個 IIFE 模組：
1. `AssetAudio`：Web Audio API 提示音與震動回饋
2. `AssetExcelIO`：RFC 4180 CSV 解析、SheetJS `.xlsx` 讀寫（保留 12 位數編號不轉科學記號）
3. `AssetDataProvider`：`LocalStorageProvider` + `PowerAutomateProvider`
4. `AssetPhotoStore`：IndexedDB 照片與特徵向量儲存、JSZip 匯出／匯入
5. `AssetScannerEngine`：原生 `BarcodeDetector` / ZXing WASM 條碼解碼引擎
6. `AssetOcrEngine`：Tesseract.js OCR 文字辨識與欄位指派
7. `AssetVisualEngine`：邊界種子去背／MediaPipe 物件分割與視覺特徵比對
8. `Main Controller`：狀態管理、O(1) 索引與統計、連續掃描卡片流、6 分頁路由
9. `JP PDA Script`：EDA 暗色模式與硬體快捷鍵（Vol- / Vol+）

---

## 5. 形式化不變量與效能指標

### 5.1 必須恆成立的不變量（由 `tests/properties.test.mjs` 15 項測試把關）
- **分割守恆**：`scanned + missing === total`、`0 <= mismatch <= issueCount <= scanned <= total`、`totalIssues === issueCount + unknownCount`。
- **掃描與確認盤點冪等性**：重複掃描或重複呼叫 `confirmAssetScan` 不改變計數。
- **重複編號可達性**：主表同名資產透過 `assetsByCode` 桶狀索引皆可逐一盤到。
- **設定切換保真**：切換 `normalizeCode` 時依列索引遷移 `state.scans`，不遺失進度。
- **全形半形一致**：`normalizeCode` 統一轉換全形 ASCII。

### 5.2 效能基準（10,000 筆資產，`node tests/bench.mjs`）
- `getStats()` × 200：< 10 ms（實測 4.96 ms）
- `processScannedCode()` × 200：< 50 ms（實測 32.27 ms）
- `addAssetToMasterList()` × 50：< 10 ms（實測 3.68 ms）
- `renderInventoryList()` × 20：< 10 ms（實測 2.92 ms）

---

## 6. Android APK 封裝規格

- **原始碼**：`android/AndroidManifest.xml`、`android/src/com/jpcat0000/ev2asset/MainActivity.java`
- **Package**：`com.jpcat0000.ev2asset`（minSdk 24 / targetSdk 35）
- **行為**：啟動載入 `https://jpcat0000.github.io/EV2ASSET/`，主框架離線錯誤時自動降級至 `file:///android_asset/index.html`；自動申請並授權 `CAMERA` 權限；支援檔案選擇器；USB 鍵盤熱插拔不重載。
