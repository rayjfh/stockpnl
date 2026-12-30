import { it, expect, vi } from "vitest";
import worker, { indices } from "../scripts/worker.js";
it("盤中成交價、微秒時間、排除試撮、代號限制", async () => {
  const env = { ORIGIN: "https://test.example", FUGLE_KEY: "test" };
  const req = (symbols) =>
    new Request("https://demo.example", {
      method: "POST",
      headers: { Origin: env.ORIGIN },
      body: JSON.stringify({ symbols }),
    });
  const t = Date.now();
  const fetcher = vi.fn(async () =>
    Response.json({
      symbol: "2330",
      previousClose: 490,
      lastPrice: 610,
      lastTrade: { price: 501, time: t * 1000 },
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  try {
    const quote = await (await worker.fetch(req(["2330"]), env)).json();
    expect(quote[0]).toMatchObject({
      price: "501",
      prev: "490",
      at: new Date(t).toISOString(),
    });
    fetcher.mockImplementationOnce(async () =>
      Response.json({
        symbol: "2330",
        isTrial: true,
        lastTrade: { price: 699, time: t * 1000 },
      }),
    );
    expect(await (await worker.fetch(req(["2330"]), env)).json()).toEqual([]);
    expect((await worker.fetch(req(["../bad"]), env)).status).toBe(400);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("MIS 批次只傳代號，缺成交不採委買，限制來源", async () => {
  const env = { ORIGIN: "https://example.org" };
  const req = (origin = env.ORIGIN) =>
    new Request("https://demo.example", {
      method: "POST",
      headers: { Origin: origin },
      body: JSON.stringify({ symbols: ["0050", "6488"] }),
    });
  const upstream = vi.fn(async () =>
    Response.json({
      rtcode: "0000",
      msgArray: [
        { c: "0050", z: "-", b: "42", d: "20250103", t: "10:00:00" },
        { c: "6488", z: "500", y: "495", d: "20250103", t: "10:01:00" },
      ],
    }),
  );
  vi.stubGlobal("fetch", upstream);
  try {
    expect((await worker.fetch(req("https://other.example"), env)).status).toBe(
      403,
    );
    const res = await worker.fetch(req(), env);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(env.ORIGIN);
    expect(await res.json()).toEqual([
      expect.objectContaining({
        price: "500",
        s: "6488",
        prev: "495",
        at: "2025-01-03T02:01:00.000Z",
      }),
    ]);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(new URL(upstream.mock.calls[0][0]).searchParams.get("ex_ch")).toBe(
      "tse_0050.tw|otc_0050.tw|tse_6488.tw|otc_6488.tw",
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
it("跨午夜夜盤取代日盤，費半夏令時間與延遲標記", async () => {
  vi.stubGlobal("fetch", async (url, opts) => {
    if (url.includes("nasdaq"))
      return Response.json({
        data: {
          primaryData: {
            lastTradeTimestamp: "Jul 15, 2025 12:11 PM ET",
            lastSalePrice: "5,100",
            netChange: "+100",
            percentageChange: "+2%",
            isRealTime: false,
          },
        },
      });
    if (!opts.body) return Response.json({ msgArray: [] });
    const night = JSON.parse(opts.body).MarketType === "1";
    return Response.json({
      RtData: {
        QuoteList: [
          {
            SymbolID: night ? "TXFG5-M" : "TXFG5-F",
            CDate: "20250715",
            CTime: night ? "011303" : "134459",
            CLastPrice: "22000",
            CDiff: "123",
            CDiffRate: "0.56",
          },
        ],
      },
    });
  });
  try {
    const res = await worker.fetch(
      new Request("https://example.org", {
        method: "POST",
        headers: { Origin: "https://example.org" },
        body: '{"indices":true}',
      }),
      { ORIGIN: "https://example.org" },
    );
    const q = await res.json();
    expect(q.TX.at).toBe(Date.parse("2025-07-16T01:13:03+08:00"));
    expect(q.SOX.at).toBe(Date.parse("2025-07-15T16:11:00Z"));
    expect(q.SOX.delay).toContain("延遲");
    expect(q.TAIEX).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
import site from "../scripts/site-worker.js";
it("網站首頁與行情 API 分流、來源限制及自動偵測", async () => {
  const url = "https://stockpnl.rayjfh917.workers.dev/";
  const origin = "https://rayjfh.github.io";
  const env = { ASSETS: { fetch: () => new Response("home") } };
  expect(await (await site.fetch(new Request(url), env)).text()).toBe("home");
  const info = await site.fetch(
    new Request(url + "api", { headers: { origin } }),
    env,
  );
  expect(info.headers.get("access-control-allow-origin")).toBe(origin);
  expect(await info.json()).toEqual({ service: "stockpnl-quotes-v1" });
  expect(
    (
      await site.fetch(
        new Request(url + "api", {
          headers: { origin: "https://example.org" },
        }),
        env,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await site.fetch(
        new Request(url + "api", {
          method: "POST",
          headers: { origin },
          body: '{"symbols":["bad"]}',
        }),
        env,
      )
    ).status,
  ).toBe(400);
});
it("上游 520 以有時間標記的夜盤備援補值", async () => {
  const at = Date.parse("2025-07-16T04:59:59+08:00");
  const backup = {
    TX: {
      name: "近月 夜盤",
      source: "TAIFEX MIS",
      price: 23000,
      change: 20,
      percent: 0.09,
      at,
    },
    SOX: { price: -1 },
  };
  vi.stubGlobal("fetch", async (url) =>
    url.endsWith("session.json")
      ? Response.json(backup)
      : new Response(null, { status: 520 }),
  );
  try {
    const res = await site.fetch(
      new Request("https://stockpnl.rayjfh917.workers.dev/api", {
        method: "POST",
        headers: { Origin: "https://rayjfh.github.io" },
        body: '{"indices":true}',
      }),
      {},
    );
    const j = await res.json();
    expect(j.TX).toMatchObject({
      at,
      price: 23000,
      delay: "備援快照 · 非即時",
    });
    expect(j.SOX).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
it("個股缺價等待 MIS 快照間隔後只補查缺價代號", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2025-07-15T10:10:00+08:00"));
  const row = { d: "20250715", t: "10:10:00" };
  const upstream = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        rtcode: "0000",
        userDelay: 5000,
        msgArray: [
          { ...row, c: "2330", z: "-" },
          { ...row, c: "0050", z: "50" },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        rtcode: "0000",
        msgArray: [{ ...row, c: "2330", z: "999", t: "10:10:05" }],
      }),
    );
  vi.stubGlobal("fetch", upstream);
  try {
    const result = worker.fetch(
      new Request("https://a.example", {
        method: "POST",
        headers: { Origin: "https://a.example" },
        body: '{"symbols":["2330","0050"]}',
      }),
      { ORIGIN: "https://a.example" },
    );
    await vi.advanceTimersByTimeAsync(5200);
    expect(await (await result).json()).toHaveLength(2);
    expect(upstream.mock.calls[1][0]).not.toContain("0050");
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
it("費半備援以美東收盤日標示，沒有時分時不宣稱即時", async () => {
  const result = await indices({}, async (url) => {
    if (!url.includes("/SOX/chart")) throw Error("HTTP520");
    return {
      data: {
        symbol: "SOX",
        lastSalePrice: "6,123.45",
        timeAsOf: "Dec 18, 2025",
        netChange: "+50",
        percentageChange: "+0.82%",
      },
    };
  });
  expect(result.SOX).toMatchObject({
    price: 6123.45,
    delay: "盤後日資料 · 僅提供日期",
    at: Date.parse("2025-12-18T21:00:00Z"),
  });
});
import { observations } from "../scripts/fred.mjs";
it("費半前收排除重複交易日與缺漏", () => {
  const row = (date, price) =>
    `<td align="right">${date}:&nbsp;</td> <td class="series-obs value">${price}</td>`;
  const first = row("2025-04-07", "5,123.45");
  expect(observations(first + first)).toBeNull();
  expect(
    observations(
      first + first + row("2025-04-06", ".") + row("2025-04-04", "5,098.20"),
    ),
  ).toEqual({ date: "2025-04-07", price: 5123.45, prev: 5098.2 });
});

it("即時來源中斷時選取近月一般盤和費半上一個有效收盤", async () => {
  const result = await indices({}, async (url) => {
    if (url.includes("DailyMarketReportFut")) {
      const row = {
        Date: "20250106",
        Contract: "TX",
        TradingSession: "一般",
        Last: "20100",
        Change: "100",
        "%": "0.5%",
        "ContractMonth(Week)": "202501",
      };
      return [
        { ...row, Last: "20400", "ContractMonth(Week)": "202502" },
        { ...row, TradingSession: "盤後", Last: "20000" },
        row,
      ];
    }
    if (url.includes("fredgraph"))
      return "2025-01-02,4000\n2025-01-03,.\n2025-01-06,4040\n";
    throw Error("HTTP403");
  });
  expect(result.TX).toMatchObject({
    price: 20100,
    at: Date.parse("2025-01-06T05:45:00Z"),
  });
  expect(result.SOX).toMatchObject({
    price: 4040,
    change: 40,
    percent: 1,
    at: Date.parse("2025-01-06T21:00:00Z"),
  });
  expect(result.SOX.delay).toContain("僅提供日期");
});

it("正式請求收到 520 仍查詢 Nasdaq 圖表", async () => {
  vi.stubGlobal("fetch", async (url) =>
    url.includes("/SOX/chart")
      ? Response.json({
          data: {
            symbol: "SOX",
            timeAsOf: "Jul 15, 2025 12:11 PM ET",
            lastSalePrice: "5100",
            netChange: "100",
            percentageChange: "2%",
          },
        })
      : new Response(null, { status: 520 }),
  );
  try {
    expect((await indices({})).SOX).toMatchObject({
      price: 5100,
      source: "Nasdaq",
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

import {
  listedBreadth,
  otcBreadth,
  readClosingReports,
  withClosingBackup,
} from "../scripts/breadth.js";
it("收盤統計只取股票欄，保留零家數並排除漲跌停括號", () => {
  const report = {
    stat: "OK",
    date: "20250715",
    tables: [
      {},
      {
        title: "漲跌證券數合計",
        fields: ["類型", "股票", "整體市場"],
        data: [
          ["上漲(漲停)", "1,001(3)", "9,000"],
          ["持平", "0", "10"],
          ["下跌(跌停)", "31(0)", "8,000"],
        ],
      },
    ],
  };
  expect(listedBreadth(report)).toEqual({
    date: "2025-07-15",
    up: 1001,
    flat: 0,
    down: 31,
  });
  expect(listedBreadth({ ...report, date: "20250230" })).toBeUndefined();
  report.tables[1].data[1][1] = "";
  expect(listedBreadth(report)).toBeUndefined();
  expect(
    otcBreadth([
      {
        Date: "1140715",
        PriceRiseCompanyNumbers: "70",
        PriceFlatCompanyNumbers: "2",
        PriceDeclineCompanyNumbers: "0",
      },
    ]),
  ).toEqual({ date: "2025-07-15", up: 70, flat: 2, down: 0 });
});
it("盤後代理只讀固定報表，隔離失敗的市場，不轉送來源憑證", async () => {
  const origin = "https://rayjfh.github.io";
  const url = "https://stockpnl.rayjfh917.workers.dev/api/breadth";
  const upstream = vi.fn(async (url) =>
    url.includes("tpex.org.tw")
      ? Response.json([
          {
            Date: "1140715",
            PriceRiseCompanyNumbers: "14",
            PriceFlatCompanyNumbers: "5",
            PriceDeclineCompanyNumbers: "9",
          },
        ])
      : new Response(null, { status: 503 }),
  );
  vi.stubGlobal("fetch", upstream);
  try {
    expect(
      (
        await site.fetch(
          new Request(url, { headers: { origin: "https://example.org" } }),
          {},
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await site.fetch(
          new Request(url, { method: "POST", headers: { origin } }),
          {},
        )
      ).status,
    ).toBe(405);
    expect(upstream).not.toHaveBeenCalled();
    const response = await site.fetch(
      new Request(url, { headers: { origin, "X-API-Key": "test-only" } }),
      {},
    );
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(await response.json()).toEqual({
      otcBreadth: { date: "2025-07-15", up: 14, flat: 5, down: 9 },
    });
    expect(upstream).toHaveBeenCalledTimes(3);
    // The deployed Worker compatibility date supports manual redirects.
    for (const [, options] of upstream.mock.calls)
      expect(options.redirect).toBe("manual");
    expect(JSON.stringify(upstream.mock.calls)).not.toContain("test-only");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("Worker 僅從 Pages 補回指定市場報表，不轉送查詢參數或金鑰", async () => {
  const base = "https://stockpnl.rayjfh917.workers.dev";
  const env = { ASSETS: { fetch: () => new Response(null, { status: 404 }) } };
  const upstream = vi.fn(async () => Response.json({ report: true }));
  vi.stubGlobal("fetch", upstream);
  try {
    for (const file of [
      "market-overview.json",
      "market-session.json",
      "indices.json",
    ]) {
      const res = await site.fetch(
        new Request(base + "/" + file + "?ignored=private-value", {
          headers: { "X-API-Key": "secret-value" },
        }),
        env,
      );
      expect(await res.json()).toEqual({ report: true });
      expect(upstream).toHaveBeenLastCalledWith(
        "https://rayjfh.github.io/stockpnl/" + file,
        expect.objectContaining({ redirect: "manual" }),
      );
    }
    expect(
      (await site.fetch(new Request(base + "/private.json"), env)).status,
    ).toBe(404);
    expect(upstream).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(upstream.mock.calls)).not.toMatch(
      /private-value|secret-value/,
    );
    upstream.mockResolvedValueOnce(new Response("<html>Missing</html>"));
    expect(
      (await site.fetch(new Request(base + "/indices.json"), env)).status,
    ).toBe(503);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("櫃買中心彙總表依欄名取值，僅在缺漏時改查官方 OpenAPI", async () => {
  const report = {
    stat: "ok",
    date: "20250715",
    tables: [
      {
        title: "上櫃股票當日彙總資訊",
        fields: [
          "上漲家數",
          "漲停家數",
          "下跌家數",
          "跌停家數",
          "平盤家數",
          "未成交(含暫停交易)家數",
        ],
        data: [["8", "2", "3", "1", "5", "6"]],
      },
    ],
  };
  const load = vi.fn(async (url) => {
    if (url.includes("twse.com.tw")) throw Error();
    if (url.includes("/openapi/"))
      return [
        {
          Date: "1140715",
          PriceRiseCompanyNumbers: "8",
          PriceDeclineCompanyNumbers: "3",
          PriceFlatCompanyNumbers: "5",
        },
      ];
    return report;
  });
  const expected = { date: "2025-07-15", up: 8, flat: 5, down: 3 };
  expect((await readClosingReports(load)).otcBreadth).toEqual(expected);
  expect(load).toHaveBeenCalledTimes(2);
  report.tables[0].fields[4] = "";
  expect((await readClosingReports(load)).otcBreadth).toEqual(expected);
  expect(load).toHaveBeenLastCalledWith(expect.stringContaining("/openapi/"));
});

it("盤後定時更新可補齊上櫃，不得以舊檔覆蓋交易所或轉送其他欄位", async () => {
  const original = { date: "2025-07-15", up: 3, flat: 1, down: 5 };
  const backup = {
    breadth: { ...original, date: "2025-07-14" },
    otcBreadth: { ...original, note: "ignored" },
    vix: { price: 22 },
  };
  const upstream = vi.fn(async (url) => {
    if (url.includes("github.io")) return Response.json(backup);
    if (url.includes("twse.com.tw"))
      return Response.json({
        date: "20250715",
        stat: "OK",
        tables: [
          {
            title: "漲跌證券數合計",
            fields: ["項目", "股票"],
            data: [
              ["上漲", "3"],
              ["持平", "1"],
              ["下跌", "5"],
            ],
          },
        ],
      });
    return new Response(null, { status: 503 });
  });
  vi.stubGlobal("fetch", upstream);
  try {
    const response = await site.fetch(
      new Request("https://stockpnl.rayjfh917.workers.dev/api/breadth"),
      {},
    );
    expect(await response.json()).toEqual({
      breadth: original,
      otcBreadth: original,
    });
  } finally {
    vi.unstubAllGlobals();
  }
  for (const invalid of [
    { date: "2025-02-30" },
    { date: "2999-12-31" },
    { up: -1 },
    { down: null },
    { flat: 0.5 },
  ])
    expect(
      withClosingBackup({}, { breadth: { ...original, ...invalid } }),
    ).toEqual({});
});

import { localFuture, localIndices, localStocks } from "../scripts/lan.js";
it("內網 TXF 使用秒級時間，拒絕過期、未來與無效報價", () => {
  const row = { time: 1700000000, price: 210, prev: 200 },
    now = row.time * 1000;
  expect(localFuture(row, now + 300000)).toMatchObject({
    at: now,
    change: 10,
    percent: 5,
  });
  expect(localFuture(row, now + 300001)).toBeUndefined();
  expect(localFuture(row, now - 10001)).toBeUndefined();
  expect(localFuture({ ...row, prev: 0 }, now)).toBeUndefined();
});
it("內網優先供應台指期，缺值時恢復官方查詢", async () => {
  const read = vi.fn(async () => {
    throw Error("offline");
  });
  const official = (env, _, tx) => indices(env, read, tx);
  const data = {
    TXF: { time: Math.floor(Date.now() / 1000), price: 300, prev: 305 },
  };
  const result = await localIndices(
    "local",
    async () => Response.json(data),
    official,
  );
  expect(result.TX.source).toBe("內網 TXF");
  expect(JSON.stringify(read.mock.calls)).not.toContain("taifex.com.tw");
  await localIndices(
    "local",
    async () => {
      throw Error();
    },
    official,
  );
  expect(JSON.stringify(read.mock.calls)).toContain("taifex.com.tw");
});

it("加權與費半內網優先，股票用台北時間且排除過期和無效代號", async () => {
  const now = Math.floor(Date.now() / 1000);
  const time = new Date(now * 1000 + 28800000)
    .toISOString()
    .slice(0, 19)
    .replaceAll("-", "")
    .replace("T", " ");
  const row = { price: 110, prev: 100, time };
  const load = async () =>
    Response.json({
      t00: row,
      "^SOX": { ...row, time: now },
      1234: row,
      1235: { ...row, time: "20250230 12:00:00" },
    });
  const result = await localIndices("local", load, async () => ({
    SOX: { source: "primary" },
  }));
  expect(result.TAIEX.at).toBe(now * 1000);
  expect(result.SOX.source).toBe("內網行情");
  expect((await localStocks("local", load)).map((q) => q.s)).toEqual(["1234"]);
});

import { localVix, futureSeries, stockRows } from "../scripts/feed.js";
it("台指 VIX 僅保留台北當日有效走勢，過期或異常回退", () => {
  const time = 86400 - 28800 + 60;
  const row = {
    time,
    price: 21,
    points: [
      [time - 5, 20],
      [time - 61, 10],
      [time - 10, 19],
      [time + 1, 22],
      null,
    ],
  };
  expect(localVix(row, time * 1000)).toMatchObject({
    history: [19, 20, 21],
    time: "00:01:00",
  });
  for (const age of [301, -11])
    expect(localVix(row, (time + age) * 1000)).toBeUndefined();
  expect(localVix({ ...row, price: 0 }, time * 1000)).toBeUndefined();
});

it("台指期跨午夜按實際時間排序、去重、隔離日盤，保留最新成交", () => {
  const time = Date.parse("2026-12-30T00:01:00+08:00") / 1000;
  const row = {
    price: 110,
    prev: 100,
    time,
    marketStatus: "night",
    points: [
      [time - 5, 101],
      [time - 90, 102],
      [time - 5, 104],
      [time, 111],
      [time + 1, 115],
      [time - 45000, 99],
      [time - 3, -3],
      null,
    ],
  };
  expect(futureSeries(row, time * 1000)?.points).toEqual([
    [time - 90, 102],
    [time - 5, 104],
    [time, 110],
  ]);
  expect(futureSeries(row, time * 1000 + 300001)).toBeUndefined();
  const now = Math.floor(Date.now() / 1000);
  expect(stockRows({ 2330: { time: now, price: 10, prev: 9 } })[0].price).toBe(
    "10",
  );
});
