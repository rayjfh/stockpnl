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
