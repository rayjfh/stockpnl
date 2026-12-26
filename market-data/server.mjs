import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { timingSafeEqual } from "node:crypto";
const { ORIGINS, DASHBOARD, MARKET_TOKEN, ALPACA_KEY, ALPACA_SECRET } =
  process.env;
if (!MARKET_TOKEN || MARKET_TOKEN.length < 32)
  throw Error("Set a random MARKET_TOKEN of at least 32 characters");
const allowed = new Set(
  ORIGINS.split(",").map((x) => new URL(x.trim()).origin),
);
const upstream = new URL("/api/quotes", DASHBOARD);
const pages = "https://rayjfh.github.io/stockpnl/";
const db = new DatabaseSync("/data/market.sqlite");
db.exec(
  "CREATE TABLE IF NOT EXISTS points(symbol TEXT, source TEXT, at INTEGER, price REAL, PRIMARY KEY(symbol,source,at))",
);
const save = db.prepare("INSERT OR REPLACE INTO points VALUES(?,?,?,?)");
const series = db.prepare(
  "SELECT price FROM points WHERE symbol=? AND source=? AND at<=? ORDER BY at DESC LIMIT 60",
);
const remove = db.prepare(
  "DELETE FROM points WHERE symbol=? AND source=? AND at < ?",
);
const cache = new Map();
function get(key, url, ttl, headers) {
  const old = cache.get(key);
  if (old?.until > Date.now()) return old.task;
  const task = fetch(url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  })
    .then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    })
    .catch(() => null);
  cache.set(key, { task, until: Date.now() + ttl });
  return task;
}
const tw = /^(?:\d{4}|00\d{2,4}[A-Z]?|\d{4}[A-Z]{1,2})$/;
const us = /^[A-Z]{1,6}(?:\.[A-Z])?$/;
const indexCodes = ["t00", "TXF", "^SOX", "^IXIC", "^DJI", "^GSPC", "^VIX"];
function valid(symbol) {
  return tw.test(symbol) || us.test(symbol) || indexCodes.includes(symbol);
}
function point(price, prev, at, source, delay) {
  if (
    !Number.isSafeInteger(at) ||
    at < Date.UTC(2000, 0, 1) ||
    at > Date.now() + 60000 ||
    !Number.isFinite(price) ||
    price <= 0
  )
    return;
  return {
    price,
    prev: Number.isFinite(prev) && prev > 0 ? prev : null,
    at,
    source,
    delay,
  };
}
function monitor(row) {
  if (!row || row.daily) return;
  const at =
    typeof row.time === "number"
      ? row.time * 1000
      : Date.parse(
          String(row.time).replace(
            /^(\d{4})(\d\d)(\d\d) (\d\d:\d\d:\d\d)$/,
            "$1-$2-$3T$4+08:00",
          ),
        );
  return point(row.price, row.prev, at, "盤勢站", "延遲未定");
}
const iexEnabled = !!(ALPACA_KEY && ALPACA_SECRET);
async function quotes(symbols) {
  const [raw, daily] = await Promise.all([
    get("monitor", upstream, 10000),
    symbols.some((s) => tw.test(s))
      ? get("tw", pages + "tw.json", 300000)
      : null,
  ]);
  const rows = {};
  const missing = [];
  for (const s of symbols) {
    let q = monitor(raw?.[s]);
    if (tw.test(s) && Array.isArray(daily)) {
      const d = daily.find((x) => x.s === s);
      const close =
        d && point(+d.price, +d.prev, Date.parse(d.at), d.source, "盤後日資料");
      if (close && (!q || close.at > q.at)) q = close;
    }
    if (q) rows[s] = q;
    if (
      iexEnabled &&
      us.test(s) &&
      s !== "TXF" &&
      (!q || Date.now() - q.at > 60000)
    )
      missing.push(s);
  }
  if (missing.length) {
    const codes = missing.sort().join(",");
    const data = await get(
      "iex:" + codes,
      "https://data.alpaca.markets/v2/stocks/snapshots?feed=iex&symbols=" +
        encodeURIComponent(codes),
      30000,
      { "APCA-API-KEY-ID": ALPACA_KEY, "APCA-API-SECRET-KEY": ALPACA_SECRET },
    );
    for (const s of missing) {
      const snap = data?.[s],
        trade = snap?.latestTrade;
      const q = point(
        trade?.p,
        snap?.prevDailyBar?.c,
        Date.parse(trade?.t),
        "Alpaca IEX",
        "單一交易所",
      );
      if (q && q.at > (rows[s]?.at ?? 0)) rows[s] = q;
    }
  }
  for (const [s, q] of Object.entries(rows)) {
    save.run(s, q.source, q.at, q.price);
    remove.run(s, q.source, Date.now() - 30 * 86400000);
    q.points = series
      .all(s, q.source, q.at)
      .reverse()
      .map((r) => r.price);
  }
  return rows;
}
async function indices() {
  const upstreamRows = await get("monitor", upstream, 10000);
  const result = {};
  for (const [code, id, name] of [
    ["t00", "TAIEX", "加權指數"],
    ["^SOX", "SOX", "費城半導體"],
    ["TXF", "TX", "台指期"],
  ]) {
    const r = upstreamRows?.[code],
      q = monitor(r);
    if (!q?.prev) continue;
    const change = q.price - q.prev;
    const value = { ...q, change, percent: (change / q.prev) * 100, name };
    if (id === "TX") {
      if (!/^TXF[A-L]\d-[FM]$/.test(r.contract)) continue;
      const night = r.contract.endsWith("-M"),
        t = new Date(q.at + 28800000).toISOString().slice(11, 19);
      if (
        night
          ? t > "05:00:00" && t < "15:00:00"
          : t < "08:45:00" || t > "13:45:00"
      )
        continue;
      value.name += night ? "夜盤" : "日盤";
      result[night ? "TX_NIGHT" : "TX_DAY"] = value;
    }
    result[id] = value;
  }
  return result;
}
let count = 0;
setInterval(() => {
  count = 0;
  for (const [k, v] of cache) if (v.until < Date.now()) cache.delete(k);
}, 60000).unref();
createServer(async (req, res) => {
  const origin = req.headers.origin;
  const send = (status, obj = {}) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      Vary: "Origin",
    });
    res.end(JSON.stringify(obj));
  };
  if (origin && !allowed.has(origin)) return send(403);
  if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Headers", "Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET");
    return send(204);
  }
  if (req.method !== "GET") return send(405);
  const expected = Buffer.from("Bearer " + MARKET_TOKEN),
    got = Buffer.from(req.headers.authorization ?? "");
  if (got.length !== expected.length || !timingSafeEqual(expected, got))
    return send(401);
  if (++count > 90) return send(429);
  try {
    const url = new URL(req.url, "http://localhost"),
      path = url.pathname;
    if (path === "/api/health")
      return send(200, {
        service: "market-data-v1",
        iexEnabled,
        monitor: !!(await get("monitor", upstream, 10000)),
      });
    if (path === "/api/indices") return send(200, await indices());
    if (path === "/api/quotes" || path === "/api/sparks") {
      const symbols = [
        ...new Set((url.searchParams.get("symbols") ?? "").split(",")),
      ];
      if (symbols.length > 32 || !symbols.every(valid)) return send(400);
      const rows = await quotes(symbols);
      return send(
        200,
        path === "/api/quotes"
          ? rows
          : Object.fromEntries(
              Object.entries(rows).map(([s, q]) => [s, q.points]),
            ),
      );
    }
    const fields = new Map([
      ["/api/vix", "vix"],
      ["/api/breadth", "breadth"],
      ["/api/margin", "margin"],
      ["/api/institutional", "funds"],
      ["/api/sentiment", "sentiment"],
      ["/api/overview", "overview"],
    ]);
    if (!fields.has(path)) return send(404);
    const data = await get("overview", pages + "market-overview.json", 300000);
    if (!data) return send(503);
    const key = fields.get(path);
    if (key === "overview") return send(200, data);
    if (key === "sentiment" && data.breadth) {
      const { up, flat, down, date } = data.breadth,
        total = up + flat + down;
      if (total)
        return send(200, {
          date,
          score: Math.round((100 * (up + flat / 2)) / total),
          source: "上市漲跌家數",
        });
    }
    return data[key] ? send(200, data[key]) : send(503);
  } catch {
    return send(502);
  }
}).listen(8910, "0.0.0.0");
