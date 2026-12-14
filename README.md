# StockPnL 股票損益

繁中、無登入、單機帳本。可輸入券商截圖、持股快照和交易。首次顯示隔離的模擬組合，不寫入持股。請先確認資料日期，盤後檔並非即時報價。沒有設定行情來源也能用手動現價和昨收記帳。

## 安裝

使用 Node.js 24、npm 和 curl。在專案根目錄執行以下命令。

```sh
npm ci
node scripts/taiwan.mjs
npm run dev
```

第二行可略過。下載失敗時仍可使用本機功能。開啟終端列出的 localhost 地址。正式安裝與離線測試需 HTTPS 或 localhost，不支援直接雙擊 HTML。正式版建置使用以下命令。若在網站根目錄部署，省略 BASE_PATH。

```sh
BASE_PATH=/stockpnl/ npm run build
BASE_PATH=/stockpnl/ npx vite preview
```

## 使用

1. 從組合下拉選單新增帳本或關閉示範。手動新增或匯入第一筆資料也會退出示範。TWD 和 USD 分開計價，不加總不同貨幣。台股以數字開頭，支援含字母的 ETF，美股以字母開頭。台股以「股」輸入，美股最多十位小數。
2. 按匯入截圖，可多選相簿、拖放或直接貼上。每張最多 16 MB。確認畫面展開原文，逐欄核對日期、買賣方向、股數、成本和費稅，可增加或移除資料列。黃底提示缺漏、較低文字信心或高風險欄位，未標黃也需要核對。方向不明時表單以持股模式開啟。確認儲存前不寫入資料庫。可選擇保留原圖。
3. 新增持股作為期初基準，或指定快照時間。未填時間的快照視為當日收盤，未填日期視為所有交易之前。匯入同代號快照會替換之前的快照，只套用快照時間之後的買賣。快照前的交易仍在明細，但績效從新基準重算。不要將已含當日交易的庫存當作期初。完整重算請輸入期初數量和所有後續交易。賣出不能超過庫存。
4. 手動填現價及昨收，或等待來源回傳更新的價格。個股點開可看完整數字、更新價格、編輯或刪除快照。交易紀錄可改買賣。遇到分割或除權息，核對券商調整後的股數、成本及參考價，編輯快照並註記，再更新手動價格與昨收。特殊事件提醒採缺昨收、備註或價差超過 20% 的啟發式規則，無公司行動資料庫。
5. 設定齒輪提供頻率、儲存狀態、原圖管理、JSON 備份與還原、CSV 匯出及雙重確認清除。JSON 包含所有七表，偏好留在裝置。CSV 僅含原始持股與交易，不能用來還原。換機、改網域、清除資料及更新前請先備份。
6. iOS Safari 分享 → 加入主畫面。Android 或桌面 Chrome 可選擇安裝。首次連線等候 Service Worker 完成快取，之後可離線開啟及查看舊價，重新上線再更新。無背景報價。歷史記錄只在前景有可用同日新行情及完整市值時寫入，同分鐘會覆寫，沒有每日自動補歷史。修改過去資料不回寫舊觀測點。

## 行情、時間與授權

- [證交所個股日成交](https://data.gov.tw/dataset/11549) 及 [櫃買中心收盤行情](https://data.gov.tw/dataset/11371) 為盤後資料。依各資料集的[政府資料開放授權條款](https://data.gov.tw/license)標示來源。採用 [TWSE OpenAPI](https://openapi.twse.com.tw/) 和 [TPEx OpenAPI](https://www.tpex.org.tw/openapi/) 的日行情。上線前核對端點當期使用條款，開放日資料不代表取得即時交易資訊的轉授權。
- 實測兩端點的 Origin 請求未見 Access-Control-Allow-Origin。以 Node 建置腳本各取整批一次，失敗最多重試兩次，不在瀏覽器直接跨域輪詢。尚未確認官方數字配額。預設 Actions 平日台北 17:20 部署，可能排隊或漏執行。行情日期採原資料日期搭配正常收盤時間 13:30，並非最後成交秒數。昨收依收盤減漲跌推算，特殊日可能是調整後參考價。無成交、未知代號或檔案失敗時可能缺值。兩個端點各自容錯，下載中斷的檔案不自動發布。可將兩份完整原始 JSON 路徑依序當作腳本參數。
- 預設 30 秒檢查，盤後整批檔最短自動下載間隔 10 分鐘，手動更新可立即重抓。日行情逾 24 小時、其餘行情逾 5 分鐘提示過期。時間表僅估算平日一般交易時段，不辨識假日、提早收市、熔斷與盤前盤後。美股與台股按各市場當地日期計算，畫面報價時間以裝置時區顯示。
- 美股預設手動。選用 [Finnhub Quote](https://finnhub.io/docs/api/quote) 的個人 Worker，可取得美股報價與來源時間。依[方案頁](https://finnhub.io/pricing)免費方案為個人使用，每分鐘 60 次，官方不建議持續高頻輪詢。Worker 每次最多 12 檔美股，快取 60 秒，建議頻率 60 秒以上或手動，無交易所完整即時性保證。未使用 [Alpha Vantage](https://www.alphavantage.co/premium)，其一般免費用量 25 次／日不宜盤中輪詢。
- 選用 Worker 時，在個人 Cloudflare Worker 部署 scripts/worker.js，設定 ORIGIN 為 Pages 原點（無路徑與尾斜線），TW_URL 為已發布的完整 tw.json 網址，FINNHUB_KEY 僅設在 Worker Secret。GitHub Repository Variables 的 VITE_QUOTE_WORKER 設為 HTTPS workers.dev 完整網址，重新建置。只送 POST JSON 的 symbols 字串陣列，無股數、成本、相片或交易。行情商會知道被查代號，Worker 會接觸來源 IP。請關閉請求記錄並自行配置存取控制和速率限制。Origin 檢查不等同身分驗證，請勿將個人授權服務開放給他人。沒有代建服務或註冊帳號。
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
- 台股盤中可使用 [富果 Intraday Quote](https://developer.fugle.tw/docs/data/http-api/intraday/quote)。先確認[方案與授權](https://developer.fugle.tw/docs/pricing/)，申請個人 API Key。將 scripts/worker.js 部署為私人 Cloudflare Worker，在 Worker Secrets 新增 FUGLE_KEY，ORIGIN 填網站原點。台股專用時不用 FINNHUB_KEY。TW_URL 選填，僅在盤中缺價時補盤後檔。啟用前限制流量並保護端點，來源檢查無法防止非瀏覽器濫用。
- 在設定底部貼上自己的 HTTPS workers.dev 網址並套用即可連接本次工作階段。長期設定用 VITE_QUOTE_WORKER 重新建置。不要把金鑰放進網址、原始碼、對話或 VITE 變數。一次最多 15 個台股代號，每檔每次更新用一次配額，依帳號限制調整更新間隔。以 6 檔、30 秒一次為例，每分鐘約 12 次，手動刷新另計。
- 使用 lastTrade.price 和微秒成交時間，略過試撮。顯示最近一筆成交而非串流逐筆報價，無新成交時時間不變。來源延遲依授權方案，另有輪詢等待時間。截圖、成本與股數不送到代理。設定前沒有台股盤中來源。

### GitHub Actions 選用 Worker 部署
在 Settings → Secrets and variables → Actions 設定 Secrets 的 CLOUDFLARE_API_TOKEN（限指定帳戶的 Worker 編輯權限）、CLOUDFLARE_ACCOUNT_ID 和 FUGLE_KEY。Variables 的 WORKER_ORIGIN 填網站 HTTPS 原點，無子路徑及尾斜線。未設定此變數時跳過部署。首次手動執行 StockPnL Worker，之後 main 更新代理程式時會自動部署。將 Worker 的 HTTPS URL 填入 VITE_QUOTE_WORKER 變數再執行 Pages。私人倉庫的 Pages 依帳戶方案而定。

## 一組富果金鑰直連

設定 → 富果 API Key → 勾選「在此裝置記住金鑰」→ 驗證並連接富果。預設每 30 秒在前景查詢目前組合的台股，每次每檔一次請求，驗證用 2330。依授權方案調整間隔。使用最近成交時間，休市或無新成交不會製造新價格。示範帳本不查價。免設 GitHub Secrets 或 Cloudflare，啟用時台股優先使用直連。不要把金鑰提交至 Git 或寫入 VITE 變數。

預設只存在分頁記憶體。勾選記住後，瀏覽器會在獨立的 StockPnLDevice IndexedDB 存放 AES-GCM 密文和不可匯出的 CryptoKey，重開自動解密。備份與 CSV 不包含金鑰。相同 origin（含此 GitHub Pages 網域的其他專案）執行的程式仍能使用 CryptoKey，因此只在可信的私人環境啟用。設定中可中斷並清除，清除全部資料時也會移除。瀏覽器清除網站資料、換裝置或切換至隔離的 PWA 儲存區可能需重新輸入。富果會收到金鑰和查詢代號，不傳持股數量、成本或圖片。
