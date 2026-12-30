import { feedConfig } from "./db";
export function validateFeed(url: string, enabled: boolean) {
  const parsed = feedConfig.safeParse({
    id: "quotes",
    url: url.trim(),
    enabled,
  });
  if (!parsed.success)
    throw Error("請填完整的 HTTP 或 HTTPS 網址，不含帳密、查詢參數或金鑰。");
  return parsed.data;
}
const pending = new Map<string, Promise<Record<string, unknown>>>();
export function fetchFeed(url: string) {
  const running = pending.get(url);
  if (running) return running;
  const task = readFeed(url).finally(() => pending.delete(url));
  pending.set(url, task);
  return task;
}
async function readFeed(url: string): Promise<Record<string, unknown>> {
  const valid = validateFeed(url, true);
  const insecure =
    location.protocol === "https:" && new URL(valid.url).protocol === "http:";
  const reason = insecure
    ? "無法讀取 HTTP 行情。本站使用 HTTPS，請將行情服務改為 HTTPS，並允許本站跨域讀取。"
    : "無法讀取行情。請檢查 VPN、憑證及伺服器的 CORS 設定。";
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./feed-worker.js", import.meta.url));
    function stop() {
      clearTimeout(timer);
      worker.terminate();
    }
    const timer = setTimeout(() => {
      stop();
      reject(Error("連線逾時，請確認 VPN 和行情服務。"));
    }, 8000);
    worker.onerror = () => {
      stop();
      reject(Error("行情讀取程式無法啟動，請重新載入。"));
    };
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error)
        reject(Error(data.error === "network" ? reason : data.error));
      else resolve(data.data);
    };
    worker.postMessage(valid.url);
  });
}
