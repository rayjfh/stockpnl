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
    expect(q.TX_DAY.at).toBe(Date.parse("2025-07-15T13:44:59+08:00"));
    expect(q.TX_NIGHT).toEqual(q.TX);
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
