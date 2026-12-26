# 系統架構

## 資料流

React / Tailwind 畫面呼叫 Editor，檔案經 Canvas 自動裁邊、縮放、灰階、反相與對比強化後進入本機 Tesseract Worker。scripts/assets.mjs 在 npm ci 時將 LSTM 核心、Worker 和 eng、chi_tra 模型複製至 public/ocr。沒有 CDN 或外部 OCR。src/ocr.ts 的 parsers 先嘗試表格，再嘗試標籤語法。新券商可實作 Parser 並插入較前順位，若無法可靠解析就回傳空陣列。深色雙行版型由 src/inventory.ts 在通用解析前分欄辨識。

OCR 草稿只留在記憶體。Editor 確認後透過 src/db.ts 的 save 和 Zod 驗證，在同一 Dexie 交易寫入。持股的唯一鍵為組合加代號。交易透過組合、代號、方向、日期、正規化時間、數量和成交價檢查重複。完全相同的合法分筆成交也會遭攔截，需對帳後合併費稅與數量。無時間交易依同日排序推算，請優先補齊時間，否則可能影響成本或賣超檢查。

## StockPnLDB

|表|內容|
|---|---|
|portfolios|組合 ID 和名稱|
|holdings|各組合目前採用的基準快照，含券商未實現損益和事件備註|
|transactions|買賣事件，股數與金額用十進位字串|
|dailySnapshots|組合、幣別、市場日期和分鐘觀測值，每日取最後一點|
|priceCache|依代號共用的最近行情，手動報價也跨組合共用|
|importHistory|批次時間與筆數|
|screenshots|選擇性原圖 data URL|

v1 → v2 新增交易組合索引和備註。還原只接受目前 JSON 備份版本，先檢查資料型別及組合，再在交易內重建。寫入失敗時回滾。清除全部資料保留應用程式資源及顯示偏好。

## 投資計算

src/model.ts 以 decimal.js 48 位有效數精度按時間重播交易。買入總支出計入移動平均成本，賣出淨額扣除售出股數的平均成本即已實現損益。未實現為市值減剩餘成本。累計為兩者之和。總報酬率分母為快照成本加後續全部買入支出，並非年化或時間加權報酬。當日損益為目前市值減昨收乘期初股數，再加當日賣出毛額、減買入毛額與雙邊費稅。當日報酬率以期初市值為分母。零分母、缺價或缺必需欄位會顯示破折號；缺少日期、交易時間或費稅等會標示估算。未填費稅計算時以零估算，不回填原始紀錄。使用者漏匯的交易無法自動偵測。

src/market.ts 的 MarketDataProvider 在前景載入行情，src/main.tsx 寫入快取。跨幣別不換算。個人圖只畫本機觀測值。模擬走勢由固定種子生成，不進資料庫。Lightweight Charts 使用市場當地時間顯示。vite-plugin-pwa 預快取網站與 OCR 靜態資源，行情另由 IndexedDB 管理。Service Worker 更新不應刪除個人資料。

## 市場指數直達頁

`/stockpnl/#market` 直接開啟市場指數。Worker 和 Pages 快照分別保留期交所 TX_DAY、TX_NIGHT，TX 繼續代表較新一盤。舊格式依盤別名稱分流，一般盤日報只補日盤。行情時間取自來源，快照標明延遲。玩股網僅提供使用者點選的原頁連結，開頁不連線至玩股網。
