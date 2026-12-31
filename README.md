# 盤勢站

將本目錄的 HTML、CSS、JavaScript、圖示及 manifest.webmanifest 放入網站的 market-board 子目錄，保留相對路徑。無須建置，請勿發布 .git 目錄。

網站根目錄須提供同來源唯讀 GET 介面。/api/config 提供初始卡片，/api/quotes 提供行情快照，/api/sparks 提供歷史走勢，/api/stream 提供 SSE 推播。反向代理應停用推播緩衝和快取。卡片版面只存於瀏覽器。推播尚未接通或重連期間保留「快照」標示。
