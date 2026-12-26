import { tallySnapshot, combine, type Market } from "./breadth";
import { remember, recall, forget } from "./vault";
export let saved = false;
export async function resume() {
  try {
    key = await recall();
    saved = !!key;
  } catch {
    key = "";
    saved = false;
  }
}
const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("stockpnl-disconnect")
    : null;
if (channel)
  channel.onmessage = () => {
    key = "";
    saved = false;
    window.dispatchEvent(new Event("stockpnl-disconnect"));
  };
import { quote, type Quote } from "./model";
let key = "",
  pause = 0;
export class QuoteError extends Error {}
export async function disconnect() {
  await forget();
  saved = false;
  channel?.postMessage("clear");
  key = "";
}
export function configured() {
  return !!key;
}
function fetchStock(path: string, token: string) {
  return fetch("https://api.fugle.tw/marketdata/v1.0/stock/" + path, {
    headers: { "X-API-KEY": token },
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
}
async function get(s: string, token: string) {
  if (!/^\d{4,6}[A-Z]{0,2}$/.test(s) || !token)
    throw new QuoteError("請檢查台股代號與金鑰");
  if (Date.now() < pause) throw new QuoteError("富果查詢達上限，請稍後重試");
  const r = await fetchStock("intraday/quote/" + s, token);
  if (r.status === 401 || r.status === 403)
    throw new QuoteError("富果拒絕授權，請檢查金鑰或方案權限");
  if (r.status === 429) {
    pause = Date.now() + 60000;
    throw new QuoteError("富果查詢達上限，已暫停一分鐘");
  }
  if (!r.ok) throw new QuoteError("富果查詢失敗（" + r.status + "）");
  const q = await r.json();
  if (q.symbol !== s) throw new QuoteError("富果回傳代號不符");
  return q;
}
export async function authorize(input: string, persist = false) {
  const token = input.trim();
  if (!/^[!-~]+$/.test(token)) throw new QuoteError("請輸入有效的富果 API Key");
  await get("2330", token);
  if (persist) {
    try {
      await remember(token);
    } catch {
      throw new QuoteError("無法在此瀏覽器保存金鑰，請取消勾選後重試");
    }
  }
  saved = persist;
  key = token;
}
export async function directQuotes(symbols: string[]) {
  const token = key,
    out: Quote[] = [];
  let error: unknown;
  for (let i = 0; i < symbols.length; i += 4) {
    if (key !== token) break;
    await Promise.all(
      symbols.slice(i, i + 4).map(async (s) => {
        try {
          const q = await get(s, token),
            t = q.lastTrade;
          if (!t || q.isTrial || t.isTrial || !(t.price > 0)) return;
          const ms = Math.floor(t.time / 1000);
          if (!Number.isFinite(ms) || ms < 1e12 || ms > Date.now() + 60000)
            return;
          const price = (v: number) => (v > 0 ? String(v) : undefined);
          out.push(
            quote.parse({
              s,
              price: String(t.price),
              prev: price(q.previousClose),
              open: price(q.openPrice),
              high: price(q.highPrice),
              low: price(q.lowPrice),
              at: new Date(ms).toISOString(),
              source: "富果 Fugle",
              delay: "成交報價 · 延遲依方案",
              state: q.isClose ? "收盤" : "最近成交",
            }),
          );
        } catch (e) {
          error = e;
        }
      }),
    );
    if (
      pause > Date.now() ||
      (error instanceof QuoteError && error.message.includes("授權"))
    )
      break;
  }
  if (key !== token) return [];
  if (!out.length)
    throw error || new QuoteError("富果尚無有效成交，保留原有價格");
  return out;
}

// Snapshots and individual quotes have separate quotas.
let snapshotPause = 0;
const permission = "請確認富果快照權限";
const limit = "富果快照已達上限";
const failure = "富果快照查詢失敗";

export async function marketSnapshots(blocked: ReadonlySet<Market>) {
  const token = key;
  if (!token) throw new QuoteError("富果已中斷");
  const getMarket = async (market: Market) => {
    if (blocked.has(market)) return { message: permission, denied: true };
    if (Date.now() < snapshotPause) return { message: limit };
    try {
      const response = await fetchStock(
        "snapshot/quotes/" + market + "?type=COMMONSTOCK",
        token,
      );
      if (response.status === 401 || response.status === 403)
        return { message: permission, denied: true };
      if (response.status === 429) {
        snapshotPause = Date.now() + 60000;
        return { message: limit };
      }
      if (!response.ok) return { message: failure };
      const row = tallySnapshot(await response.json(), market, Date.now());
      return row ? { row } : { message: "尚無今日快照" };
    } catch {
      return { message: failure };
    }
  };
  const [listed, otc] = await Promise.all([getMarket("TSE"), getMarket("OTC")]);
  if (token !== key) throw new QuoteError("富果已中斷");
  const all = combine(listed.row, otc.row);
  const denied = new Set<Market>();
  if (listed.denied) denied.add("TSE");
  if (otc.denied) denied.add("OTC");
  return {
    TSE: listed.row,
    OTC: otc.row,
    all,
    messages: {
      TSE: listed.message,
      OTC: otc.message,
      all:
        listed.message ?? otc.message ?? (all ? undefined : "兩市快照未同步"),
    },
    denied,
  };
}
