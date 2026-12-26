// Fixed public closing reports, shared by Pages and the stockpnl site Worker.
function counts(rawDate, values) {
  if (typeof rawDate !== "string" || !/^\d{8}$/.test(rawDate)) return;
  const date = rawDate.replace(/(....)(..)(..)/, "$1-$2-$3");
  const at = Date.parse(date);
  if (
    !Number.isFinite(at) ||
    new Date(at).toISOString().slice(0, 10) !== date ||
    at > Date.now() + 8 * 3600000
  )
    return;
  const [up, flat, down] = values.map((value) => {
    const text = String(value).trim();
    return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)
      ? Number(text.replaceAll(",", ""))
      : NaN;
  });
  if ([up, flat, down].every(Number.isSafeInteger) && up + flat + down > 0) {
    return { date, up, flat, down };
  }
}

export function listedBreadth(report) {
  if (report?.stat !== "OK") return;
  const table = report.tables?.find((t) => t.title === "漲跌證券數合計");
  const column = table?.fields?.indexOf("股票");
  if (!(column > 0)) return;
  // The other column includes warrants. Parentheses contain limit-up/down subsets.
  const values = ["上漲", "持平", "下跌"].map(
    (label) =>
      table.data
        ?.find((row) => row[0]?.startsWith(label))
        ?.[column]?.split("(")[0],
  );
  return counts(report.date, values);
}

export function otcBreadth(report) {
  if (report?.stat === "ok") {
    const table = report.tables?.find(
      (t) => t.title === "上櫃股票當日彙總資訊",
    );
    if (!table?.fields || !table?.data?.[0]) return;
    const values = ["上漲家數", "平盤家數", "下跌家數"].map(
      (label) => table.data[0][table.fields.indexOf(label)],
    );
    return counts(report.date, values);
  }
  const row = report?.[0];
  if (!/^\d{7}$/.test(row?.Date)) return;
  return counts(String(Number(row.Date) + 19110000), [
    row.PriceRiseCompanyNumbers,
    row.PriceFlatCompanyNumbers,
    row.PriceDeclineCompanyNumbers,
  ]);
}

export async function readClosingReports(read) {
  async function firstValid(parse, urls) {
    for (const url of urls) {
      try {
        const result = parse(await read(url));
        if (result) return result;
      } catch {
        // Try the other official format without blocking the other exchange.
      }
    }
  }
  const [breadth, otcBreadthResult] = await Promise.all([
    firstValid(listedBreadth, [
      "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?type=MS&response=json",
    ]),
    firstValid(otcBreadth, [
      "https://www.tpex.org.tw/web/stock/aftertrading/market_highlight/highlight_result.php?l=zh-tw&o=json",
      "https://www.tpex.org.tw/openapi/v1/tpex_mainborad_highlight",
    ]),
  ]);
  return { breadth, otcBreadth: otcBreadthResult };
}

// Only carry over the dated counts, never the other market report fields.
export function withClosingBackup(current, backup) {
  const result = { ...current };
  for (const key of ["breadth", "otcBreadth"]) {
    const row = backup?.[key];
    if (typeof row?.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date))
      continue;
    const values = [row.up, row.flat, row.down];
    if (!values.every(Number.isSafeInteger)) continue;
    const valid = counts(row.date.replaceAll("-", ""), values);
    if (valid && valid.date > (current[key]?.date ?? "")) result[key] = valid;
  }
  return result;
}
