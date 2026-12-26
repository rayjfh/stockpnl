// Fixed public closing reports, shared by Pages and the stockpnl site Worker.
function counts(rawDate, values) {
  if (!/^\d{8}$/.test(rawDate)) return;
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
  const row = report?.[0];
  if (!/^\d{7}$/.test(row?.Date)) return;
  return counts(String(Number(row.Date) + 19110000), [
    row.PriceRiseCompanyNumbers,
    row.PriceFlatCompanyNumbers,
    row.PriceDeclineCompanyNumbers,
  ]);
}

export const closingReports = [
  {
    key: "breadth",
    url: "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?type=MS&response=json",
    parse: listedBreadth,
  },
  {
    key: "otcBreadth",
    url: "https://www.tpex.org.tw/openapi/v1/tpex_mainborad_highlight",
    parse: otcBreadth,
  },
];

export async function readClosingReports() {
  const reports = {};
  await Promise.all(
    closingReports.map(async ({ key, url, parse }) => {
      try {
        const response = await fetch(url, {
          redirect: "error",
          signal: AbortSignal.timeout(6000),
          cf: { cacheEverything: true, cacheTtl: 600 },
        });
        if (response.ok) reports[key] = parse(await response.json());
      } catch {
        // A delayed report on one exchange should not hide the other exchange.
      }
    }),
  );
  return reports;
}
