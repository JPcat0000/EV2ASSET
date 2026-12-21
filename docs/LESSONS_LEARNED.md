# JPAssetScan Pro (EV2ASSET) — Lessons Learned (LL)

> 本文件從整個開發、現場實測、效能優化與部署流程中淬取關鍵經驗，作為未來開發行動盤點／現場工具（Web + Android APK）的標準指引。

---

## 1. 行動現場 UX 與排版鐵律

1. **所有高頻操作按鈕必須放「畫面上方」**
   - 現場操作若彈出虛擬軟鍵盤，位於底部的按鈕會被遮擋，導致操作者慌張或誤觸。
   - **原則**：導覽分頁列、高頻動作列、結果卡操作按鈕一律置頂；下方只留純瀏覽資訊。
2. **頂部 6 分頁純 2 字文字，不混放 Icon 與非分頁按鈕**
   - 分頁列維持純 2 字文字（`條碼 / 掃槍 / 物件 / 文字 / 清單 / 資料`），圖示與文字不混用。
   - **踩坑紀錄（commit `4895e76`）**：曾把「收合標題列」按鈕放進 `.top-tab-bar` 並套用 `.nav-btn`，導致點擊收合時誤觸 `switchTab(undefined)` 切走目前分頁。**解法**：收合條必須獨立於分頁列之外，絕不共用 `.nav-btn`。
3. **紅點提示絕對不可造成換行**
   - **踩坑紀錄（commit `7d5b58d`）**：舊版 `.nav-btn` 殘留直向 flex 排列，使異常數字徽章掉到「清單」下方換行。**解法**：改用 `position: absolute` 的 7px 小紅點，並強制 `white-space: nowrap`。
4. **相機畫面應採橫向 `16:9` 且預設關閉**
   - 直式相機佔滿螢幕會擠壓結果區；橫向 `16:9` 讓上方按鈕、即時畫面與下方結果卡同時可見。
   - 預設待機不開相機可省電，也避免一進頁面就跳權限彈窗。
   - 「條碼 / 物件 / 文字」三分頁共用同一相機預覽，解決拍物件與掃文字時「看不到鏡頭在拍什麼」的盲拍痛點。
5. **暗色模式必須檢查所有狀態卡片對比度**
   - **踩坑紀錄（commit `0b5ed64`）**：`data-state="info"`（已盤過）卡片在暗色模式沿用了淺藍底色配白字，導致編號與品名幾乎不可見。**解法**：所有狀態（`idle / ok / warn / err / info`）皆須顯式定義暗色底色與高對比文字色。
6. **結果區採用「連續掃描卡片流」**
   - 現場連刷多件資產時，單筆卡片會被下一筆覆蓋。改為**最新置頂的堆疊卡片流**，未建檔資產不跳窗中斷連掃，事後在該張卡片直接點按鈕處理，並提供只清畫面不刪資料的 `清除卡片` 鈕。
7. **「建立資產」與「確認盤點」必須分離**
   - 現場新增未建檔資料時，不應自動算入「已盤到」，避免誤建檔灌水盤點數；拆成兩顆相鄰按鈕最安全。
8. **正式工具移除所有「模擬／Demo」按鈕**
   - 測試期使用的模擬掃描、模擬銘牌、模擬物件按鈕在現場只會造成誤觸與干擾，上線前應全數移除。

---

## 2. 硬體整合（USB 條碼槍、相簿、相機）

1. **USB / 藍牙 HID 條碼槍必備三件事**
   - 輸入框設 `inputmode="none"`：可聚焦接收掃碼槍鍵盤輸入，但**不會彈出 Android 軟鍵盤**佔畫面；旁附「鍵盤」切換鈕供手動輸入。
   - **全形英數自動轉半形**：中文輸入法狀態下掃碼槍可能送出全形字元（如 `ＡＳＴ－００１`），必須在 `normalizeCode()` 統一轉成半形 ASCII。
   - **全域快速輸入監聽**：偵測快速連續字元（< 90ms 間隔）＋ `Enter`，在任何分頁都能自動切到 `掃槍` 分頁完成比對。
2. **「選相簿」絕對不要加 `capture="environment"`**
   - **踩坑紀錄（commit `4895e76`）**：`<input type="file" accept="image/*" capture="environment">` 在 Android 會強制開相機而非相簿。真正要選相簿時，只能寫 `accept="image/*"`。
3. **相機權限與 HTTPS / APK**
   - `file://` 或 `http://` 在 Chrome 會被拒開相機（`Permission denied`）；必須透過 **HTTPS（GitHub Pages）** 或 **原生 Android WebView APK**（自動申請 `CAMERA` 權限並在 `onPermissionRequest` 授權）。
   - Android `AndroidManifest.xml` 務必加上 `android:configChanges="orientation|screenSize|keyboard|keyboardHidden|..."`，否則插拔 USB 條碼槍或旋轉螢幕會導致 WebView 重載、丟失當下狀態。

---

## 3. 效能優化與程式碼精簡（188x 加速 / -82.9% 行數）

1. **避免在單次掃描路徑做 `O(N)` 全表掃描與同步序列化**
   - 初始版本單次掃描會呼叫 3 次 `O(N)` `getStats()`、2 次 `O(N log N)` 排序、重建隱藏清單 DOM、並同步 `JSON.stringify` 整份 10,000 筆資料表（耗時 25ms+／筆）。
   - **標準解法**：
     - `O(1)` 增量統計快取（`statsCache`）與區域快取（`knownLocationsCache`）
     - 增量索引更新（新增單筆不重跑 `rebuildIndex()`）
     - 分頁惰性渲染（非當前分頁不重繪）＋ `requestAnimationFrame` 合併連續掃描卡片更新
     - `stateVersion` 簽章快取清單渲染
     - 150ms 防抖持久化（搭配 `pagehide` / `beforeunload` 強制落盤）
2. **實測成果（N = 10,000 筆資產）**
   - 熱點總耗時：`8,256.50 ms` → **`43.82 ms`**（**188.4x 加速**）
   - 檔案行數：`7,725 行` → **`1,322 行`**（**-82.9%**，零外部建置依賴、單檔即可部署）

---

## 4. 隱含不變量與 Property-Based Testing

把所有修過的 Bug 與邊界條件鎖進 [tests/properties.test.mjs](file:///home/antigravity/JPcat0000/EV2ASSET/tests/properties.test.mjs)（15/15 通過），避免日後重構回歸。實戰中抓出的 5 個真實反例：

| # | 隱含不變量 | 反例（原程式 Bug） | 根治解法 |
|---|---|---|---|
| 1 | 主表重複編號皆可被掃描 | `assetByCode` 只存第一筆，第二筆 `DUP-001__#2` 永遠不可達 | 改用 `assetsByCode` 桶狀索引，優先命中尚未盤點的列 |
| 2 | 切換 `normalizeCode` 不遺失已盤紀錄 | 重建索引後 key 改變，`state.scans` 變成孤兒 | `rebuildIndex()` 依列索引遷移既有 `state.scans` |
| 3 | 新增位置不產生重複區域 | 未先 `.trim()` 就寫入 `customZones`，導致 `"  Room A  "` 與 `"Room A"` 並存 | 統一先 `.trim()` 再比對與寫入 |
| 4 | 臨時編號 `TMP-NNN` 永不碰撞 | 存在 `TMP-9007199254740992` 時 `+1` 溢位碰撞 | 加入 `Number.isSafeInteger` 檢查與 `assetByCode` 迴避迴圈 |
| 5 | 全形條碼能比對半形主表 | `processScannedCode('ＡＳＴ－００１')` 未轉半形導致查無資產 | 在 `normalizeCode()` 統一執行 `toHalfWidthAscii()` |

---

## 5. 部署與工具鏈經驗

1. **沙盒預覽視窗無法代表正式 CORS 環境**
   - App 內建預覽框跑在沙盒 iframe 中，會封鎖對 Power Automate 的外部 `fetch()`（顯示 `Failed to fetch`）；遇到此類錯誤應先用 Node 單元測試驗證程式邏輯，再於正式 HTTPS 網域實測。
2. **GitHub Pages 獨立子專案模式**
   - 建立獨立公開倉庫（如 `JPcat0000/EV2ASSET`）並啟用 Pages，自動掛載於 `https://jpcat0000.github.io/EV2ASSET/`，且可直接同倉發佈 `JPAssetScan-Pro.apk` 供手機一鍵下載。
3. **無 Gradle 依賴的 5 秒原生 APK 打包流**
   - 使用 `javac` → `d8` → `aapt2` → `zipalign` → `apksigner` 直接產出 77 KB 的 v2/v3 簽章 APK，零網路依賴、極速重編。
