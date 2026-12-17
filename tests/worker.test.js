import { it, expect, vi } from "vitest";
import worker from "../scripts/worker.js";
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
