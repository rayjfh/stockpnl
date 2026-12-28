import { db } from "./db";
import { fetchFeed } from "./feed";
import { stockRows } from "../scripts/feed";
import { quote, isTaiwan, type Quote } from "./model";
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
export const publicSite = "https://stockpnl.rayjfh917.workers.dev";
let manual = false;
export async function discover() {
  if (
    endpoint ||
    manual ||
    ![publicSite, "https://rayjfh.github.io"].includes(location.origin)
  )
    return false;
  try {
    const url = publicSite + "/api";
    const info = await request(url, undefined, 6000);
    if (manual || endpoint || info?.service !== "stockpnl-quotes-v1")
      return false;
    endpoint = url;
    return true;
  } catch {
    return false;
  }
}
export function connect(url: string) {
  if (
    url &&
    !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev(?:\/api)?\/?$/i.test(url)
  )
    throw Error("請使用自己的 HTTPS workers.dev 網址，不可填入 API 金鑰");
  manual = true;
  endpoint = url;
}
export const market: MarketDataProvider = {
  async fetch(symbols) {
    if (!symbols.every(isTaiwan)) throw Error("僅支援台股");
    const data: unknown[] = [];
    if (endpoint) {
      for (let i = 0; i < symbols.length; i += 15) {
        try {
          const batch = await request(endpoint, {
            symbols: symbols.slice(i, i + 15),
          });
          if (Array.isArray(batch)) data.push(...batch);
        } catch {
          break;
        }
      }
    }
    if (!endpoint || data.length < symbols.length) {
      try {
        const daily = await request(import.meta.env.BASE_URL + "tw.json");
        for (const item of daily)
          if (
            symbols.includes(item.s) &&
            !data.some((v) => quote.safeParse(v).data?.s === item.s)
          )
            data.push(item);
      } catch (error) {
        if (!data.length) throw error;
      }
    }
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
export function state() {
  const time = new Date().toLocaleString("en-US", {
    timeZone: "Asia/Taipei",
    weekday: "short",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  const t = time.slice(-5);
  return !/Sat|Sun/.test(time) && t >= "09:00" && t < "13:30"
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
];
export function sample() {
  const list = demo;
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

export async function withLocalBackup(
  symbols: string[],
  primary: Promise<Quote[]>,
) {
  let rows: Quote[] = [];
  let failure: unknown;
  try {
    rows = await primary;
  } catch (error) {
    failure = error;
  }
  const missing = new Set(symbols.filter((s) => !rows.some((q) => q.s === s)));
  if (missing.size) {
    try {
      const feed = await db.feeds.get("quotes");
      const backup = feed?.enabled
        ? stockRows(await fetchFeed(feed.url))
        : import.meta.env.VITE_LOCAL_INDICES === "1"
          ? await request("/local-stocks", {}, 9500)
          : [];
      for (const item of backup) {
        const q = quote.safeParse(item);
        if (q.success && missing.delete(q.data.s)) rows.push(q.data);
      }
    } catch {
      /* Keep valid primary quotes. */
    }
  }
  if (!rows.length && failure) throw failure;
  return rows;
}
