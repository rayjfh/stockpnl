// Fixed public indices only. No portfolio or user-selected symbols.
import { indices, eastern } from "./worker.js";
import { writeFile, readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
async function read(url, options = {}) {
  const args = [
    "-fsS",
    "-A",
    "StockPnL/1.0 (+https://rayjfh.github.io/stockpnl/)",
    "--max-time",
    "20",
    "--retry",
    "1",
    "-H",
    "Accept: application/json",
  ];
  if (options.body)
    args.push("-H", "Content-Type: application/json", "--data", options.body);
  const { stdout } = await promisify(execFile)("curl", [...args, url], {
    maxBuffer: 2000000,
  });
  return options.text ? stdout : JSON.parse(stdout);
}
const current = await indices({}, read);
console.log("TWSE / TX day / TX night / SOX", current.status);
const data = {};
const keys = ["TX", "TX_DAY", "TX_NIGHT", "SOX", "TAIEX"];
for (const id of keys) {
  const quote = current[id];
  if (quote) {
    data[id] = {
      ...quote,
      delay: quote.delay.includes("僅提供日期")
        ? "備援盤後日資料 · 僅提供日期"
        : "備援快照 · 非即時",
    };
    console.log(id, quote.source, new Date(quote.at).toISOString());
  }
}
try {
  const daily = JSON.parse(await readFile("public/indices.json", "utf8")).SOX;
  if (
    daily &&
    (!data.SOX || daily.date > new Date(data.SOX.at).toISOString().slice(0, 10))
  ) {
    data.SOX = {
      ...daily,
      at: eastern(daily.date + " 16:00 ET"),
      delay: "備援盤後日資料 · 僅提供日期",
    };
  }
} catch {
  /* independent daily file */
}
if (process.env.GITHUB_ACTIONS) {
  try {
    const previous = await read(
      "https://rayjfh.github.io/stockpnl/market-session.json",
    );
    for (const id of keys) {
      const old = previous[id];
      if (
        old?.price > 0 &&
        Number.isFinite(old.at) &&
        old.at <= Date.now() &&
        old.at > (data[id]?.at || 0)
      )
        data[id] = old;
    }
  } catch {
    /* first deployment */
  }
}
console.log("Available indices", Object.keys(data));
await writeFile("public/market-session.json", JSON.stringify(data));
