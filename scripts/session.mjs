// Fixed public indices only. No portfolio or user-selected symbols.
import { indices } from "./worker.js";
import { writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
async function read(url, options = {}) {
  const args = [
    "-fsS",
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
  return JSON.parse(stdout);
}
const current = await indices({}, read);
console.log("TWSE / TX day / TX night / SOX", current.status);
const data = {};
for (const id of ["TX", "SOX", "TAIEX"]) {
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
await writeFile("public/market-session.json", JSON.stringify(data));
