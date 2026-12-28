# StockPnL 股票損益

繁中、無登入、單機帳本。可匯入券商庫存截圖與持股快照。首次顯示隔離的模擬組合，不寫入持股。請先確認資料日期，盤後檔並非即時報價。沒有設定行情來源也能用手動現價和昨收記帳。

## 安裝

使用 Node.js 24、npm 和 curl。在專案根目錄執行以下命令。

```sh
npm ci
node scripts/taiwan.mjs
node scripts/indices.mjs
npm run dev
```

兩個行情腳本可略過。下載失敗時仍可使用本機功能。開啟終端列出的 localhost 地址。正式安裝與離線測試需 HTTPS 或 localhost，不支援直接雙擊 HTML。正式版建置使用以下命令。若在網站根目錄部署，省略 BASE_PATH。

```sh
BASE_PATH=/stockpnl/ npm run build
BASE_PATH=/stockpnl/ npx vite preview
```

## 使用

1. 從組合下拉選單新增帳本或關閉示範。手動新增或匯入第一筆資料也會退出示範。僅支援台股，股數請輸入整數，ETF 支援字母尾碼。舊版海外紀錄保留於本機及 JSON 備份，不顯示或計入損益。
2. 按匯入截圖，可多選相簿、拖放或直接貼上。每張最多 16 MB。確認畫面展開原文，逐欄核對日期、股數、成本和市價，可增加或移除資料列。黃底提示缺漏、較低文字信心或高風險欄位，未標黃也需要核對。偵測到逐筆買賣時會提示改用庫存截圖。確認儲存前不寫入資料庫。可選擇保留原圖。
3. 新增持股作為期初基準，或指定快照時間。未填時間的快照視為當日收盤，未填日期視為所有交易之前。匯入同代號快照會替換之前的快照，只套用快照時間之後的買賣。快照前的交易仍在明細，但績效從新基準重算。不要將已含當日交易的庫存當作期初。只有庫存時，無法還原盤中買賣現金流，今日損益僅供估算。賣出不能超過庫存。
4. 手動填現價及昨收，或等待來源回傳更新的價格。個股點開可看完整數字、更新價格、編輯或刪除快照。舊版買賣資料保留在個股詳細頁。遇到分割或除權息，核對券商調整後的股數、成本及參考價，編輯快照並註記，再更新手動價格與昨收。特殊事件提醒採缺昨收、備註或價差超過 20% 的啟發式規則，無公司行動資料庫。
5. 設定齒輪提供頻率、儲存狀態、原圖管理、JSON 備份與還原、CSV 匯出及雙重確認清除。JSON v3 包含八表並可讀取 v2 備份，偏好留在裝置。CSV 僅含原始持股與交易，不能用來還原。換機、改網域、清除資料及更新前請先備份。
6. iOS Safari 分享 → 加入主畫面。Android 或桌面 Chrome 可選擇安裝。首次連線等候 Service Worker 完成快取，之後可離線開啟及查看舊價，重新上線再更新。無背景報價。歷史記錄只在前景有可用同日新行情及完整市值時寫入，同分鐘會覆寫，沒有每日自動補歷史。修改過去資料不回寫舊觀測點。

## 行情、時間與授權

- [證交所個股日成交](https://data.gov.tw/dataset/11549) 及 [櫃買中心收盤行情](https://data.gov.tw/dataset/11371) 為盤後資料。依各資料集的[政府資料開放授權條款](https://data.gov.tw/license)標示來源。採用 [TWSE OpenAPI](https://openapi.twse.com.tw/) 和 [TPEx OpenAPI](https://www.tpex.org.tw/openapi/) 的日行情。上線前核對端點當期使用條款，開放日資料不代表取得即時交易資訊的轉授權。
- 實測兩端點的 Origin 請求未見 Access-Control-Allow-Origin。以 Node 建置腳本各取整批一次，失敗最多重試兩次，不在瀏覽器直接跨域輪詢。尚未確認官方數字配額。預設 Actions 在平日多個時段部署，可能排隊或漏執行。行情日期採原資料日期搭配正常收盤時間 13:30，並非最後成交秒數。昨收依收盤減漲跌推算，特殊日可能是調整後參考價。無成交、未知代號或檔案失敗時可能缺值。兩個端點各自容錯，下載中斷的檔案不自動發布。可將兩份完整原始 JSON 路徑依序當作腳本參數。
- 預設 30 秒檢查，盤後整批檔最短自動下載間隔 10 分鐘，手動更新可立即重抓。日行情逾 24 小時、其餘行情逾 5 分鐘提示過期。時間表僅估算平日一般交易時段，不辨識假日、提早收市、熔斷與盤前盤後。依台北日期計算，畫面報價時間以裝置時區顯示。
- 選用 Worker 時，在個人 Cloudflare Worker 部署 scripts/worker.js，設定 ORIGIN 為 Pages 原點（無路徑與尾斜線），TW_URL 為已發布的完整 tw.json 網址，FUGLE_KEY 僅設在 Worker Secret。GitHub Repository Variables 的 VITE_QUOTE_WORKER 設為 HTTPS workers.dev 完整網址，重新建置。只送 POST JSON 的 symbols 字串陣列，無股數、成本、相片或交易。行情商會知道被查代號，Worker 會接觸來源 IP。請關閉請求記錄並自行配置存取控制和速率限制。Origin 檢查不等同身分驗證，請勿將個人授權服務開放給他人。沒有代建服務或註冊帳號。
- 未設定代理且未啟用富果直連時不送出代號。MarketDataProvider 可另接已授權的盤中來源，傳回 Quote 陣列，價格為十進位字串，at 為 UTC ISO 時間，delay 明示延遲。自訂網域需同步收窄或調整 index.html 的 connect-src。

## 隱私

IndexedDB 的 StockPnLDB 和備份沒有額外加密，瀏覽器清除、容量不足或私密瀏覽可能遺失資料。資料不跨裝置同步。相同 origin 的程式能讀取同一資料庫，GitHub Pages 同帳號不同子路徑通常共用 origin，建議使用專屬來源。OCR 語言包、WASM 和 Worker 均由同站提供，圖片不外傳。無 Cookie 持股、分析碼及廣告。LocalStorage 僅存顯示、排序、頻率和組合選擇。請勿將備份或真實截圖提交到版本庫。持久化申請由瀏覽器決定，無法保證成功。

## GitHub Pages

1. 建立目標 Repository，提交本目錄的原始碼、lockfile 和 .github，不提交 node_modules、dist、public/tw.json、備份或真實資料。
2. 在 Settings → Pages 選 GitHub Actions，確認允許 Pages 部署及 Actions。將 main 推送至該 Repository，或手動執行 StockPnL Pages。
3. 工作流以 Node 24 安裝、執行型別和 lint、Vitest、Chromium 測試、下載公開日資料，再以 configure-pages 的 base_path 建置正式版並部署 dist。根站和專案子目錄都使用對應 base，Manifest 和 Service Worker 相對於該目錄。從 Actions 的 deploy 輸出開啟實際網址。
4. 首次上線核對 manifest、sw.js、ocr 及 tw.json。開發伺服器不註冊 PWA。版本更新自動換快取，IndexedDB 不會被清除。

## 測試

```sh
npm run check
npm run lint
npm test
npx playwright install chromium
BASE_PATH=/stockpnl/ npm run build
npm run e2e
```

已有 Chromium 可用 CHROMIUM=/usr/bin/chromium npm run e2e。盤後檔測試在未準備 tw.json 時略過。tests/sample.png 與 tests/zh.png 是合成圖。詳見 [架構](ARCHITECTURE.md) 與 [維護規則](AGENTS.md)。

TradingView Lightweight Charts™ Copyright © TradingView, Inc. [TradingView](https://www.tradingview.com/) · Apache 2.0

## 雙行庫存與盤中報價更新

- 深色雙行庫存截圖請保留完整藍色表頭、名稱、市價／均價、股數／可下單數、損益等欄。只採計上排的持股數。src/names.json 來自 TWSE 及部分 TPEx 公開名單，只接受唯一名稱比對，請核對代號與換行處。公開清單並非自動更新。截圖價時間未知，無更新行情時僅供參考。
- 在匯入截圖視窗可讀取 UTF-8 TSV，每列依序為代號、名稱、股數、均價、市價、券商損益，使用 Tab 分隔，不含標題列、千分位或帳號。先核對再確認，同代號取代舊快照。
- 台股盤中可使用 [富果 Intraday Quote](https://developer.fugle.tw/docs/data/http-api/intraday/quote)。先確認[方案與授權](https://developer.fugle.tw/docs/pricing/)，申請個人 API Key。將 scripts/worker.js 部署為私人 Cloudflare Worker，在 Worker Secrets 新增 FUGLE_KEY，ORIGIN 填網站原點。TW_URL 選填，僅在盤中缺價時補盤後檔。啟用前限制流量並保護端點，來源檢查無法防止非瀏覽器濫用。
- 在設定底部貼上自己的 HTTPS workers.dev 網址並套用即可連接本次工作階段。長期設定用 VITE_QUOTE_WORKER 重新建置。不要把金鑰放進網址、原始碼、對話或 VITE 變數。一次最多 15 個台股代號，每檔每次更新用一次配額，依帳號限制調整更新間隔。以 6 檔、30 秒一次為例，每分鐘約 12 次，手動刷新另計。
- 使用 lastTrade.price 和微秒成交時間，略過試撮。顯示最近一筆成交而非串流逐筆報價，無新成交時時間不變。來源延遲依授權方案，另有輪詢等待時間。截圖、成本與股數不送到代理。設定前沒有台股盤中來源。

### GitHub Actions 選用 Worker 部署
在 Settings → Secrets and variables → Actions 設定 Secrets 的 CLOUDFLARE_API_TOKEN（限指定帳戶的 Worker 編輯權限）、CLOUDFLARE_ACCOUNT_ID。MIS 不需要 FUGLE_KEY，若已設定 FUGLE_KEY 則沿用富果。Variables 的 WORKER_ORIGIN 填網站 HTTPS 原點，無子路徑及尾斜線。未設定此變數時跳過部署。首次手動執行 StockPnL Worker，之後 main 更新代理程式時會自動部署。將 Worker 的 HTTPS URL 填入 VITE_QUOTE_WORKER 變數再執行 Pages。私人倉庫的 Pages 依帳戶方案而定。

## 一組富果金鑰直連

設定 → 富果 API Key → 勾選「在此裝置記住金鑰」→ 驗證並連接富果。預設每 30 秒在前景查詢目前組合的台股，每次每檔一次請求，驗證用 2330。依授權方案調整間隔。使用最近成交時間，休市或無新成交不會製造新價格。示範帳本不查價。免設 GitHub Secrets 或 Cloudflare，啟用時台股優先使用直連。不要把金鑰提交至 Git 或寫入 VITE 變數。

預設只存在分頁記憶體。勾選記住後，瀏覽器會在獨立的 StockPnLDevice IndexedDB 存放 AES-GCM 密文和不可匯出的 CryptoKey，重開自動解密。備份與 CSV 不包含金鑰。相同 origin（含此 GitHub Pages 網域的其他專案）執行的程式仍能使用 CryptoKey，因此只在可信的私人環境啟用。設定中可中斷並清除，清除全部資料時也會移除。瀏覽器清除網站資料、換裝置或切換至隔離的 PWA 儲存區可能需重新輸入。富果會收到金鑰和查詢代號，不傳持股數量、成本或圖片。

## 市場指數與手動修正

「市場指數」取代交易紀錄頁。點卡片的「修改」可以切換來源、重新命名或填入手動點位與比較基準。清空點位並儲存就會回到日資料。「恢復預設指數」會確認是否一併移除手動數值。卡片配置屬本機顯示偏好，手動數值按指數代號寫入 StockPnLDB v3 的 indexLevels，納入 JSON 備份。這些點位不影響持股報價或損益。

Pages 建置時用 scripts/indices.mjs 產生 indices.json。預設平日多個時段排程，實際執行可能延後。各來源的交易日不同，失敗時顯示暫無資料。台指期為一般盤最近到期 TX 合約，換月可能有跳空。來源如下。

- [TWSE 每日收盤行情](https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX)
- [TAIFEX 期貨每日行情](https://openapi.taifex.com.tw/v1/DailyMarketReportFut)
- [Nasdaq, PHLX Semiconductor Sector Index, NASDAQSOX, via FRED, Federal Reserve Bank of St. Louis](https://fred.stlouisfed.org/series/NASDAQSOX)。資料權利歸原提供者，另行散布前須確認其條款。

## 個人 MIS 代理

[證交所 MIS](https://mis.twse.com.tw/) 的網站查詢端點有跨域限制，非保證可用的公開即時 API。使用前請確認使用權及頻率限制。優先使用已連接的富果直連，未直連時才用自有 Worker。沒有 Worker 時使用盤後檔。Worker 未配置 FUGLE_KEY 時查 MIS，已有金鑰時可在 Cloudflare 的 Workers & Pages → stockpnl-api → Settings → Variables and Secrets 設定文字變數 USE_MIS 為 1 切換。不要在前端填入 Cloudflare 權杖。

手動部署可直接將 scripts/worker.js 貼入自己的 Worker 並設定 ORIGIN 為 https://rayjfh.github.io 。在網站齒輪設定貼上該 Worker 的 workers.dev 網址並套用，或使用上方 GitHub Actions 設定永久預設值。MIS 每批最多 15 個代號，並查上市和上櫃。缺少有效成交價時不使用委買或委賣價代替，嘗試補盤後檔並保留較新的本機價格。盤中請比對時間與券商畫面，勿將快照當作逐筆報價。

### 指數盤中查詢與台指期夜盤

部署最新 scripts/worker.js，網站設定套用自己的 Worker 網址。只需一個網址，指數不需持股或富果金鑰。未設定時僅顯示盤後日檔。市場指數頁在前景依設定間隔輪詢，預設 30 秒，提供手動更新。每輪只向 Worker 傳送 `{"indices":true}`，不包含自訂卡片、名稱與點位。Worker 分別向 TWSE MIS 查 t00、TAIFEX MIS 查 TXF 一般盤與盤後盤、Nasdaq 查 SOX。前三張預設標的支援盤中來源，其他替換的日報指數仍是日資料。手動點位優先，清空並儲存可恢復自動查價。

台指期採期交所行情清單第一個標準近月合約，按日夜兩盤的成交時間選較新者。台北時間 15:00 至隔日 05:00 屬夜盤，凌晨成交日期由夜盤起始日期加一天。跨午夜顯示的是實際曆日，不是結算交易日。休市、缺價、來源失敗時不產生新報價，請看卡片時間。輪詢間隔不等於行情延遲，公開端點可能限制流量或調整欄位，使用前請確認授權。

Nasdaq 的 SOX 公開快照可能延遲。若已有授權的即時資料服務，可在 Worker 設定 SOX_URL（HTTPS，僅指向可信任的固定 SOX 端點），視需要將 SOX_TOKEN 設成 Worker Secret 作為 Bearer token。服務須回傳 JSON，price、change、percent 為數字（percent 以百分點表示），at 為含時區 ISO 時間，realtime 為布林值。只有來源明示 true 才標示即時來源。此設定不會自動訂購任何服務。

### Cloudflare 同站網頁與行情

Cloudflare Workers Builds 連結本儲存庫 main，專案 stockpnl，根目錄建置命令 `npm run build`，部署命令 `npx wrangler deploy`。使用根目錄 wrangler.jsonc 保留 dist 網站，由 scripts/site-worker.js 處理 /api。勿使用只上傳靜態檔的部署命令。若要同時產生盤後資料，可在 build 前執行兩個行情腳本。

未另設 VITE_QUOTE_WORKER 時，正式網站會先向 https://stockpnl.rayjfh917.workers.dev/api 查詢服務識別，通過後才啟用 MIS。這個 GET 不包含代號。與另行部署的 stockpnl-api 不同，此配置沿用 stockpnl 原網域，無須設定 WORKER_ORIGIN。兩個網站的本機帳本不會同步，請沿用原本記帳的網址。

### 來源失敗與備援時間

MIS 若回傳近期盤中快照但 z 為空缺符號，且 userDelay 為 5 至 6 秒，代理依該間隔只補查缺價代號一次。仍無成交時沿用快取或盤後資料，不用買賣掛單推算。

Pages 在建置時執行 scripts/session.mjs，從獨立網路擷取大盤、台指期一般盤與夜盤及費半。market-session.json 僅含三項公開指數。排程涵蓋台指期日盤、夜盤、美股盤中，以及翌日收盤後。GitHub Actions 可能延後或略過排程。Worker 或瀏覽器會在直連失敗或舊於備援時採用有日期的快照。備援會隨部署更新。瀏覽器把最近一次有效查詢結果存入 IndexedDB，即使查詢失敗或重新開啟，也能顯示取得的時間。Nasdaq 僅提供日期時，內部用美東當日 16:00 排序，介面只顯示交易日。API status 依序表示 TWSE、期交所日盤、夜盤、Nasdaq 的原始請求結果，回傳的備援資料另有標示。

指數查詢失敗時，Worker 會比對期交所 OpenAPI 一般盤近月日報、Nasdaq／FRED 有效收盤與 Pages 快照的交易時間，保留較新資料。費半日資料以美東 16 時換算排序，含冬夏令時間。台指 VIX 月檔缺少最近交易日時，建置流程會再檢查期交所當日檔的 13:45 收盤列。若仍缺值，沿用標有日期的備援資料。

### 上市櫃漲跌家數

「市場指數」可切換合計、上市與上櫃，貪婪指數與漲跌比例跟著切換。每日資料來自[證交所大盤統計](https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?type=MS&response=html)及[櫃買中心上櫃股票市場現況](https://data.gov.tw/dataset/11369)。上市只取股票欄，未成交和無比價不計為平盤。

盤中點「設定盤中快照」，用個人具備開發者以上方案權限的金鑰連接[富果 Snapshot Quotes](https://developer.fugle.tw/docs/data/http-api/snapshot/quotes/)。上市與上櫃各查詢一次，一般股口徑可能與交易所收盤統計不同。預設前景每 30 秒查詢，可調整或切換手動。快照時間及延遲依來源與方案，權限不足或不同步時保留可用資料，請核對卡片日期。

### 手機透過 VPN 連 Docker

從平常記帳的站台開啟「設定 → 內網行情 · VPN / Docker」。按「測試連線」可單次測試，勾選啟用後按「儲存行情設定」才會自動查詢。JSON 備份包含已儲存的網址與開關，請勿在網址中輸入密碼、金鑰或權杖。關閉開關後清空網址再存，可移除記錄。

預設允許的內網端點為 http://192.168.1.111:8900/api/quotes 及相同位址的 HTTPS 版本。其他內網主機需同步調整 index.html 的 connect-src 與 src/feed.ts 的 allowedFeed，再重新建置。裝置須允許區域網路連線。VPN 提供路由，HTTPS 網站仍可能封鎖 HTTP，行情服務也需允許本站的 CORS。若 Docker 已有反向代理，僅對 GET /api/quotes 允許 https://rayjfh.github.io 和 https://stockpnl.rayjfh917.workers.dev，按請求來源回傳單一 Access-Control-Allow-Origin，並加 Vary: Origin。台指期讀 TXF，時間為 Unix 秒，VIX 繼續使用期交所。無效、過期或連線失敗時保留原行情途徑。

#### 選用 Docker HTTPS 轉接

以下為範例設定，假設現有行情服務在 Compose 內稱為 quotes 且容器埠是 8900。由轉接容器接手原主機的 8900 映射，原服務只在同一 Docker 網路供轉接容器讀取。此做法會把原本的 HTTP 入口改成 HTTPS，請先確認其他用戶端相容。只允許內網或 VPN 裝置連線，不要把此埠對外開放。把含該 IP 的 SAN 且手機信任的憑證及私鑰放在主機 /etc/stockpnl-tls 目錄，檔名為 cert.pem 和 key.pem。切勿提交憑證或私鑰。將下列片段併入現有 Compose 設定，並使用同一網路。啟動後在 App 將網址改為 https://192.168.1.111:8900/api/quotes 再測試。

```yaml
services:
  quote-tls:
    image: node:24-alpine
    command: ["node", "/app/quote-tls.mjs"]
    ports: ["192.168.1.111:8900:8443"]
    volumes:
      - ./scripts/quote-tls.mjs:/app/quote-tls.mjs:ro
      - /etc/stockpnl-tls:/tls:ro
    read_only: true
```
