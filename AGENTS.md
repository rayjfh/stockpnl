# StockPnL 維護規則

- Node.js 24。npm ci 會準備本機 OCR 資源。更改後執行 npm run check、npm run lint、npm test、BASE_PATH=/stockpnl/ npm run build 與 npm run e2e。
- 使用合成資料和去識別測試圖。禁止提交個人截圖、備份、密鑰、價格快取、瀏覽器紀錄或測試輸出。不要把圖片、股數、成本或交易送往網路。不要新增分析碼。
- 保留 StockPnLDB 舊版 schema，以 Dexie 版本升級並補 migration 測試。不要在升級時清空資料。還原及批次儲存保持交易原子性。
- 金額使用 Decimal，保留輸入字串和未知空值。改變成本法、時間邊界或重複判斷時補上 Vitest，並更新架構文件。
- 擴充券商時依 src/ocr.ts 的 Parser 介面加測試。辨識後必須保留人工確認步驟。
- 新行情來源遵守授權、CORS、配額及延遲揭露。前端僅允許公開設定。不要把金鑰加進 VITE_ 變數。
- 保留繁中、紅漲綠跌、行動裝置底部導覽、亮暗兩種模式。部署前確認 Pages 子目錄和離線重開。

## UI 維護
專案內 .agents/skills 收錄 emilkowalski/skills 的五個技能（MIT，版本 8660acef2380863cd8a6f40febd208e4f396d0d2）。手機佈局參閱 mobile-native，滑動操作參閱 gestures，行情動效參閱 animation-performance。prototype 與 pick-ui-library 供設計評估。技能只供開發使用。
