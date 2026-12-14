import { quote, us, type Quote } from "./model";
export interface MarketDataProvider {
  fetch(symbols: string[]): Promise<Quote[]>;
}
export async function request(url: string, body?: object, timeout = 15000) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) throw Error("行情服務 " + r.status);
  return r.json();
}
export let endpoint: string = import.meta.env.VITE_QUOTE_WORKER || "";
export function connect(url: string) {
  if (url && !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/?$/i.test(url))
    throw Error("請使用自己的 HTTPS workers.dev 網址，不可填入 API 金鑰");
  endpoint = url;
}
export const market: MarketDataProvider = {
  async fetch(symbols) {
    const data: unknown[] = await (endpoint
      ? request(endpoint, { symbols })
      : request(import.meta.env.BASE_URL + "tw.json"));
    return data.flatMap((v) => {
      if (
        !v ||
        typeof v !== "object" ||
        !("s" in v) ||
        !symbols.includes(String(v.s))
      )
        return [];
      const x = quote.safeParse(v);
      return x.success ? [x.data] : [];
    });
  },
};
export function state(isUS: boolean) {
  const time = new Date().toLocaleString("en-US", {
    timeZone: isUS ? "America/New_York" : "Asia/Taipei",
    weekday: "short",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  const t = time.slice(-5);
  return !/Sat|Sun/.test(time) &&
    t >= (isUS ? "09:30" : "09:00") &&
    t < (isUS ? "16:00" : "13:30")
    ? "交易時段"
    : "休市時段";
}
export const stale = (q: Quote) =>
  Date.now() - Date.parse(q.at) >
  (q.delay.includes("盤後") ? 86400000 : 300000);
export const demo = [
  ["2330", "台積電", "1000", "820", "1045", "1030"],
  ["0050", "元大台灣50", "2000", "165.2", "189.50", "187.25"],
  ["2317", "鴻海", "1500", "192", "185.50", "189"],
  ["2454", "聯發科", "300", "1120", "1350", "1325"],
  ["2881", "富邦金", "3000", "78.5", "90.20", "91.40"],
  ["00878", "國泰永續高股息", "5000", "20", "22.6", "22.35"],
  ["AAPL", "Apple", "12.5", "180", "227.3", "225"],
  ["NVDA", "NVIDIA", "30", "130", "128", "131"],
  ["VOO", "Vanguard S&P 500", "2.75", "460", "512", "509"],
];
export function sample(isUS: boolean) {
  const list = demo.filter(([s]) => us(s) === isUS);
  return {
    entries: list.map(([s, name, qty, cost]) => ({
      s,
      name,
      qty,
      cost,
      p: "demo",
      side: "持股" as const,
      id: s,
      date: "2024-01-01",
      fee: "",
      tax: "",
      time: "",
      note: "",
      broker: "",
    })),
    quotes: list.map(([s, , , , price, prev]) => ({
      s,
      price,
      prev,
      at: new Date().toISOString(),
      source: "模擬",
      state: "模擬",
      delay: "模擬",
    })),
  };
}
