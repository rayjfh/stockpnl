# NAS 雙站版

此分支保留 StockPnL 的原始碼結構，盤勢站位於 market-board。兩站共用同來源唯讀行情，無須在網頁填入富果金鑰。此版本不會自行部署。

## 建置

使用 Node.js 24，在專案根目錄執行 npm ci。依原專案流程準備 public 下的 tw.json、indices.json、market-session.json、market-overview.json。這些時效性資料不納入版本控制。執行 sh scripts/build-nas.sh 後，將 dist 內容放入網站的 stockpnl 子目錄，將 market-board 整個目錄放在同層。只發布靜態檔案。更新 PWA 時須確認 CDN 未沿用舊版 HTML 和服務工作程式。

## 行情

網頁伺服器須在網站根目錄提供四個唯讀 GET 路徑。

- /api/config 提供盤勢站初始卡片配置。本機編輯只存於瀏覽器。
- /api/quotes 提供盤中快照和斷線備援。
- /api/sparks 提供盤勢站歷史走勢。
- /api/stream 提供 SSE 推播。反向代理需停用緩衝與快取。

StockPnL 預設優先讀取同來源行情。啟用自動更新時，持股與市場指數在同一分頁共用推播。此版使用 StockPnLTrialDB，不會搬移原帳本。行情設定與分支行為以本文件為準。正式站的伺服器設定、帳本、憑證及測試截圖均不在本次提交中。
