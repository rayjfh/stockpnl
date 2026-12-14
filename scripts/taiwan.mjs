import Decimal from "decimal.js";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
const urls = [
  "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
  "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
];
const output = [];
for (const url of urls) {
  try {
    const response = process.argv[urls.indexOf(url) + 2]
      ? await readFile(process.argv[urls.indexOf(url) + 2], "utf8")
      : execFileSync(
          "curl",
          [
            "--fail",
            "--silent",
            "--show-error",
            "--retry",
            "2",
            "--max-time",
            "120",
            url,
          ],
          { maxBuffer: 16000000, encoding: "utf8" },
        );
    for (const row of JSON.parse(response)) {
      const { Date: d, Code, Change } = row,
        s = Code || row.SecuritiesCompanyCode,
        price = row.ClosingPrice || row.Close;
      if (
        !/^(?:\d{4}|00\d{2,4}[A-Z]?|\d{4}[A-Z]{1,2})$/.test(s) ||
        !(+price > 0) ||
        !/^\d{7}$/.test(d)
      )
        continue;
      const at =
        1911 +
        Number(d.slice(0, 3)) +
        "-" +
        d.slice(3, 5) +
        "-" +
        d.slice(5) +
        "T05:30:00.000Z";
      const q = {
        s,
        price,
        at,
        source: Code ? "TWSE" : "TPEx",
        delay: "盤後日資料",
        state: "收盤",
      };
      for (const [key, n] of Object.entries({
        open: row.OpeningPrice || row.Open,
        high: row.HighestPrice || row.High,
        low: row.LowestPrice || row.Low,
      }))
        if (+n > 0) q[key] = n;
      if (Change?.trim() && Number.isFinite(+Change) && +price > +Change)
        q.prev = new Decimal(price).sub(Change.trim()).toFixed();
      output.push(q);
    }
  } catch (e) {
    console.warn(url, e.message);
  }
}
if (!output.length) throw Error("未取得日行情");
await writeFile("public/tw.json", JSON.stringify(output));
console.log(output.length);
