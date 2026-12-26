# 盤勢站共用行情服務

舊盤勢站繼續運作。新容器只讀取其 /api/quotes，沒有管理介面，不會修改原自選或存取帳本。僅供具備行情使用權的本人使用。

1. 將本目錄放入 NAS。在同目錄建立 .env，填入 DASHBOARD=http://舊站內網主機:8900 和 MARKET_TOKEN（用 openssl rand -hex 32 產生的隨機值），各一行。選用 Alpaca 時另填 ALPACA_KEY、ALPACA_SECRET。不要上傳 .env。
2. 執行 docker compose up -d。僅綁定 NAS 本機 127.0.0.1:8910。若原站同機，DASHBOARD 需使用容器可連線的主機位址。
3. 用 NAS 主機上的 Cloudflare Tunnel 將固定 HTTPS 主機名稱轉到 http://127.0.0.1:8910。不得轉到舊站管理埠。另建立獨立 Worker，部署 gateway.mjs，設定 API_ORIGIN 為該固定 HTTPS 來源。保留現有 StockPnL Worker。不要在代理記錄授權標頭或查詢字串。
4. 在 board.html 或 #market 的「共用行情服務」填入新 Worker 的 https://名稱.帳號.workers.dev 和 MARKET_TOKEN，限本分頁使用。兩頁的群組分開存在瀏覽器，僅傳送目前群組代號。關閉分頁需重新連線。

所有 GET 請求需 Authorization Bearer 存取碼。/api/health 回報舊站可用性及 IEX 設定。/api/quotes?symbols=2330,AAPL、/api/sparks?symbols=2330,AAPL 每次最多 32 個代號。/api/indices 提供舊站加權、台指期、費半。/api/overview、/api/breadth、/api/vix、/api/margin、/api/institutional、/api/sentiment 取自 StockPnL Pages 盤後備援，貪婪分數為上市漲跌家數推算。

舊站僅回傳其已有的報價。台股另有 Pages 日資料及前端原行情服務。美股選接 Alpaca IEX 單一交易所快照，無法涵蓋全部指數。快取 10 秒，IEX 30 秒，盤後檔 5 分鐘。折線使用查詢時累積的同來源報價，SQLite 每檔讀取最近 60 筆。停止服務用 docker compose down。移除 history 磁碟區會刪除折線紀錄。
