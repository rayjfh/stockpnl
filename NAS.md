# StockPnL NAS 版

在專案根目錄使用 Node.js 24 執行 npm ci。依原專案流程準備 public 下的 tw.json、indices.json、market-session.json、market-overview.json。執行 sh scripts/build-nas.sh，將 dist 內容放入網站的 stockpnl 子目錄。更新 PWA 時須確認 CDN 未沿用舊版 HTML 和服務工作程式。此副本不含原站部署工作流程。

預設優先讀取同來源 /api/quotes，啟用自動更新時，持股與市場指數在同一分頁共用 /api/stream 的 SSE 推播。反向代理須停用推播緩衝與快取。使用 StockPnLTrialDB，不會搬移原帳本。此版行情設定以本文件為準。
