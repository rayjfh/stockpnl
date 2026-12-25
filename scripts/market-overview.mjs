import { readFile, writeFile } from "node:fs/promises";

const twse = "https://www.twse.com.tw/rwd/zh/";
const taifex = "https://www.taifex.com.tw";
const numeric = (value) =>
  value == null || !String(value).trim()
    ? NaN
    : Number(String(value).replaceAll(",", ""));
const date = (value) =>
  /^\d{8}$/.test(value)
    ? value.replace(/(....)(..)(..)/, "$1-$2-$3")
    : undefined;

export async function writeMarketOverview(load) {
  const data = {};
  const json = (url, parse) => load(url, (body) => parse(JSON.parse(body)));
  const funds = new Map();
  function fund(report) {
    const day = date(report.date);
    const rows = report.data ?? [];
    const matching = (filter) => {
      const amounts = rows
        .filter(([name]) => filter(name))
        .map((row) => numeric(row[3]));
      return amounts.length && amounts.every(Number.isFinite)
        ? amounts.reduce((a, b) => a + b, 0)
        : NaN;
    };
    const foreign = matching((name) => name.startsWith("外資"));
    const trust = matching((name) => name === "投信");
    const dealer = matching((name) => name.startsWith("自營商"));
    if (day && [foreign, trust, dealer].every(Number.isFinite))
      funds.set(day, {
        date: day,
        foreign,
        trust,
        dealer,
        total: foreign + trust + dealer,
      });
  }
  await Promise.all([
    json(
      twse + "marginTrading/MI_MARGN?response=json&selectType=MS",
      (report) => {
        if (report.stat === "OK") data.margin = report;
      },
    ),
    json(
      twse + "afterTrading/MI_INDEX?type=ALLBUT0999&response=json",
      (report) => {
        const day = date(report.date);
        const rows = report.tables?.find(
          (table) => table.title === "漲跌證券數合計",
        );
        const count = (name) =>
          numeric(
            rows?.data
              ?.find((row) => row[0].startsWith(name))?.[2]
              ?.split("(")[0],
          );
        const [up, flat, down] = ["上漲", "持平", "下跌"].map(count);
        if (
          day &&
          [up, flat, down].every((n) => Number.isSafeInteger(n) && n >= 0) &&
          up + flat + down > 0
        )
          data.breadth = { date: day, up, flat, down };
      },
    ),
    json(
      "https://www.tpex.org.tw/www/zh-tw/afterTrading/indexSummary?response=json",
      (report) => {
        const day = date(report.date);
        const row = report.tables?.[0]?.data?.find(
          ([name]) => name === "櫃買指數",
        );
        const [price, change, percent] = (row?.slice(1, 4) ?? []).map(numeric);
        if (day && price > 0 && [price, change, percent].every(Number.isFinite))
          data.otc = { date: day, price, change, percent };
      },
    ),
    (async () => {
      const today = new Date(Date.now() + 8 * 3600000)
        .toISOString()
        .slice(0, 10);
      const previousMonth = new Date(
        Date.parse(today.slice(0, 7) + "-01") - 86400000,
      )
        .toISOString()
        .slice(0, 7);
      for (const month of [today.slice(0, 7), previousMonth]) {
        const prefix = month.replace("-", "");
        await load(
          taifex +
            "/file/taifex/Dailydownload/vix/log2data/" +
            prefix +
            "new.txt",
          (file) => {
            const values = file
              .split(/\r?\n/)
              .flatMap((line) => {
                const [rawDate, time, rawPrice] = line.trim().split(/\s+/);
                const day = date(rawDate),
                  price = numeric(rawPrice);
                return day?.startsWith(month) &&
                  day <= today &&
                  /^\d{8}$/.test(time) &&
                  price > 0 &&
                  Number.isFinite(price)
                  ? [{ date: day, price }]
                  : [];
              })
              .sort((a, b) => a.date.localeCompare(b.date))
              .slice(-10);
            if (values.length)
              data.vix = {
                ...values.at(-1),
                history: values.map((v) => v.price),
              };
          },
        );
        if (data.vix) break;
      }
      function retain({ vix }) {
        if (
          vix?.date > (data.vix?.date ?? "") &&
          vix.date <= today &&
          /^\d{4}-\d{2}-\d{2}$/.test(vix.date) &&
          Array.isArray(vix.history) &&
          vix.history.at(-1) === vix.price &&
          vix.history.every((n) => Number.isFinite(n) && n > 0)
        )
          data.vix = { ...vix, backup: true };
      }
      const local = await readFile("public/market-overview.json", "utf8").catch(
        () => null,
      );
      if (local) retain(JSON.parse(local));
      await json(
        "https://rayjfh.github.io/stockpnl/market-overview.json",
        retain,
      );
    })(),
    json(twse + "fund/BFI82U?type=day&response=json", fund),
    json(twse + "afterTrading/FMTQIK?response=json", async (report) => {
      function tradingDays(report) {
        return (report.data ?? []).flatMap(([rawDate, , , , close]) => {
          const [year, month, day] = rawDate.split("/");
          const iso = date(String(Number(year) + 1911) + month + day);
          const price = numeric(close);
          return iso && price > 0 && Number.isFinite(price)
            ? [{ date: iso, price }]
            : [];
        });
      }
      const current = tradingDays(report);
      const previous = [];
      const first = current[0]?.date;
      if (first && current.length < 10) {
        const lastMonth = new Date(
          Date.parse(first.slice(0, 7) + "-01") - 86400000,
        );
        const queryDate = lastMonth
          .toISOString()
          .slice(0, 10)
          .replaceAll("-", "");
        await json(
          twse + "afterTrading/FMTQIK?response=json&date=" + queryDate,
          (report) => {
            previous.push(
              ...tradingDays(report).filter((day) => day.date < first),
            );
          },
        );
      }
      const days = [...previous, ...current]
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-10);
      if (days.length) data.taiexHistory = days;
      await Promise.all(
        days
          .slice(-6)
          .map(({ date: day }) =>
            json(
              twse +
                "fund/BFI82U?type=day&response=json&dayDate=" +
                day.replaceAll("-", ""),
              fund,
            ),
          ),
      );
    }),
  ]);
  const latest = [...funds.values()].sort((a, b) =>
    b.date.localeCompare(a.date),
  )[0];
  if (latest) {
    const recent = data.taiexHistory
      ?.filter((day) => day.date <= latest.date)
      .slice(-5)
      .map((day) => funds.get(day.date));
    data.funds = {
      ...latest,
      fiveDay:
        recent?.length === 5 &&
        recent[4]?.date === latest.date &&
        recent.every(Boolean)
          ? recent.reduce((sum, day) => sum + day.total, 0)
          : null,
    };
  }
  // Use only a completed session from the exchange's one-day VIX file.
  const tradingDay = data.taiexHistory?.at(-1)?.date ?? data.breadth?.date;
  if (tradingDay && tradingDay > (data.vix?.date ?? "")) {
    const raw = tradingDay.replaceAll("-", "");
    await load(taifex + "/cht/7/getVixData?filesname=" + raw, (file) => {
      const close = file
        .split(/\r?\n/)
        .map((line) => line.trim().split(/\s+/))
        .find(([day, time]) => day === raw && time === "13450000");
      const price = numeric(close?.[2]);
      if (Number.isFinite(price) && price > 0) {
        data.vix = {
          date: tradingDay,
          price,
          history: [...(data.vix?.history ?? []), price].slice(-10),
        };
      }
    });
  }
  await writeFile("public/market-overview.json", JSON.stringify(data));
}
