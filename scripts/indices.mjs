import { writeMarketOverview } from "./market-overview.mjs";
import { observations } from "./fred.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile } from "node:fs/promises";
const quotes = {};
const number = (x) => Number(String(x).replaceAll(",", "").replace("%", ""));
function add(id, name, source, date, price, change, percent) {
  const day = String(date).replaceAll("-", "");
  if (!/^\d{8}$/.test(day) || !name || !(number(price) > 0)) return;
  quotes[id] = {
    name,
    source,
    date: day.replace(/(....)(..)(..)/, "$1-$2-$3"),
    price: number(price),
    change: number(change),
    percent: number(percent),
  };
}
async function load(url, parse) {
  try {
    const { stdout } = await promisify(execFile)(
      "curl",
      [
        "-fsSL",
        "-A",
        "StockPnL/1.0 (+https://rayjfh.github.io/stockpnl/)",
        "--retry",
        "1",
        "--max-time",
        "35",
        url,
      ],
      { maxBuffer: 16000000 },
    );
    return await parse(stdout);
  } catch {
    console.warn("無法取得", url);
  }
}
await Promise.all([
  writeMarketOverview(load),
  load("https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX", (s) => {
    for (const r of JSON.parse(s)) {
      const name = r.指數;
      if (!name || !r.日期) continue;
      add(
        name === "發行量加權股價指數" ? "TAIEX" : "TW:" + name,
        name,
        "TWSE",
        String(+r.日期 + 19110000),
        r.收盤指數,
        r.漲跌點數 ? number(r.漲跌點數) * (r.漲跌 === "-" ? -1 : 1) : NaN,
        r.漲跌百分比,
      );
    }
  }),
  load("https://openapi.taifex.com.tw/v1/DailyMarketReportFut", (s) => {
    const month = "ContractMonth(Week)";
    const r = JSON.parse(s)
      .filter(
        (x) =>
          x.Contract === "TX" &&
          x.TradingSession === "一般" &&
          /^\d{6}$/.test(x[month]) &&
          number(x.Last) > 0,
      )
      .sort((a, b) => a[month] - b[month])[0];
    if (r)
      add(
        "TX",
        "一般盤 " + r[month],
        "TAIFEX",
        r.Date,
        r.Last,
        r.Change,
        r["%"],
      );
  }),
  load("https://fred.stlouisfed.org/graph/fredgraph.csv?id=NASDAQSOX", (s) => {
    const [[, before], [date, last]] = s
      .trim()
      .split(/\r?\n/)
      .map((x) => x.split(","))
      .filter((x) => +x[1] > 0)
      .slice(-2);
    add(
      "SOX",
      "NASDAQSOX",
      "Nasdaq / FRED",
      date,
      last,
      last - before,
      (last / before - 1) * 100,
    );
  }),
]);
if (!quotes.SOX)
  await load("https://fred.stlouisfed.org/series/NASDAQSOX", (s) => {
    const pair = observations(s);
    if (!pair) return;
    const { price, prev, date } = pair;
    add(
      "SOX",
      "NASDAQSOX",
      "Nasdaq / FRED",
      date,
      price,
      price - prev,
      (price / prev - 1) * 100,
    );
  });
for (const id of ["TAIEX", "TX", "SOX"])
  console.log(id, quotes[id] || "無資料");
await writeFile("public/indices.json", JSON.stringify(quotes));
