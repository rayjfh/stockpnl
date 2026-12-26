import { Watchlist } from "./Watchlist";
import { feed, connected } from "./feed";
import { MarketOverview, marketOverview } from "./MarketOverview";
import { endpoint, request } from "./market";
import { db, indexSnapshot, type IndexSnapshot } from "./db";
const ids = ["TAIEX", "TX", "SOX"] as const;
const overviewIds = [...ids, "TX_DAY", "TX_NIGHT"];
const time = new Intl.DateTimeFormat("zh-TW", {
  timeZone: "Asia/Taipei",
  dateStyle: "short",
  timeStyle: "medium",
  hourCycle: "h23",
});
import { useLiveQuery } from "dexie-react-hooks";
import { useState, useEffect } from "react";
type Item = {
  price: number;
  percent: number | null;
  change: number | null;
  date: string;
  name: string;
  source: string;
};
const sources: Record<string, string> = {
  TAIEX: "https://mis.twse.com.tw/stock/index.jsp",
  TX: "https://mis.taifex.com.tw/futures/",
  SOX: "https://www.nasdaq.com/market-activity/index/sox",
};
const defaults: Record<string, string> = {
  TAIEX: "大盤",
  TX: "台指期",
  SOX: "費半",
};
const fmt = (x: number | null, signed = false) =>
  x === null
    ? "—"
    : x.toLocaleString("zh-TW", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        signDisplay: signed ? "exceptZero" : "auto",
      });
function read() {
  try {
    const v = JSON.parse(localStorage.getItem("indexDisplay") || "null");
    if (
      Array.isArray(v) &&
      v.length === 3 &&
      v.every((x) => typeof x?.id === "string" && typeof x.label === "string")
    )
      return v as { id: string; label: string }[];
  } catch {
    /* use defaults */
  }
  return Object.entries(defaults).map(([id, label]) => ({ id, label }));
}
export function Indices({
  seconds,
  online,
}: {
  seconds: number;
  online: boolean;
}) {
  const url = endpoint;
  const linked = connected();
  const [overview, setOverview] = useState(() => marketOverview.parse({}));
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [backup, setBackup] = useState<Record<string, IndexSnapshot>>({});
  const [live, setLive] = useState<Record<string, IndexSnapshot>>({});
  const [busy, spin] = useState(false),
    [retry, refresh] = useState(0),
    [failed, fail] = useState<string[]>([]),
    [now, tick] = useState(Date.now);
  const cached = useLiveQuery(() => db.indexCache.toArray());
  useEffect(() => {
    let active = true,
      running = false;
    async function update() {
      tick(Date.now());
      if ((!url && !linked) || !online || document.hidden || running) return;
      running = true;
      spin(true);
      try {
        const [result, shared] = await Promise.all([
          url ? request(url, { indices: true }).catch(() => null) : null,
          linked ? feed("indices").catch(() => null) : null,
        ]);
        if (!active) return;
        const fresh: Record<string, IndexSnapshot> = {};
        for (const id of overviewIds) {
          const parsed = indexSnapshot.safeParse(result?.[id]);
          if (parsed.success && parsed.data.at <= Date.now() + 60000)
            fresh[id] = parsed.data;
          const row = indexSnapshot.safeParse(shared?.[id]);
          if (
            row.success &&
            row.data.at <= Date.now() + 60000 &&
            row.data.at > (fresh[id]?.at ?? 0)
          )
            fresh[id] = row.data;
        }
        fail(
          ids.filter((id) => !fresh[id] || fresh[id].delay.includes("備援")),
        );
        void db
          .transaction("rw", db.indexCache, async () => {
            for (const id of ids) {
              const value = fresh[id];
              if (!value) continue;
              const previous = await db.indexCache.get(id);
              if (
                !previous ||
                value.at > previous.at ||
                (value.at === previous.at && !value.delay.includes("備援"))
              )
                await db.indexCache.put({ id, ...value });
            }
          })
          .catch(() => {});
        setLive((previous) => {
          const next = { ...previous };
          for (const [key, value] of Object.entries(fresh))
            if (!next[key] || value.at >= next[key].at) next[key] = value;
          return next;
        });
      } finally {
        running = false;
        if (active) spin(false);
      }
    }
    spin(false);
    void update();
    const timer =
      seconds && (url || linked) && online
        ? window.setInterval(update, seconds * 1000)
        : undefined;
    const clock = window.setInterval(() => tick(Date.now()), 30000);
    document.addEventListener("visibilitychange", update);
    return () => {
      active = false;
      clearInterval(timer);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", update);
    };
  }, [url, online, seconds, retry, linked]);

  const levels = useLiveQuery(() => db.indexLevels.toArray());
  const [items, set] = useState(read),
    [quotes, load] = useState<Record<string, Item>>({}),
    [edit, choose] = useState(-1),
    [loading, wait] = useState(true);
  useEffect(() => {
    let active = true;
    function loadFile(name: string) {
      const path = import.meta.env.BASE_URL + name;
      // The plain path remains available from the service worker offline.
      return online
        ? request(path + "?latest=1", undefined, 4000).catch(() =>
            request(path),
          )
        : request(path);
    }
    setOverviewLoading(true);
    loadFile("market-overview.json")
      .then((data) => {
        const parsed = marketOverview.safeParse(data);
        if (active && parsed.success) setOverview(parsed.data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setOverviewLoading(false);
      });
    loadFile("market-session.json")
      .then((data) => {
        const values: Record<string, IndexSnapshot> = {};
        for (const id of overviewIds) {
          const r = indexSnapshot.safeParse(data?.[id]);
          if (r.success && r.data.at <= Date.now() + 60000)
            values[id] = {
              ...r.data,
              delay: r.data.delay.includes("僅提供日期")
                ? "備援盤後日資料 · 僅提供日期"
                : "備援快照 · 非即時",
            };
        }
        if (active) setBackup(values);
      })
      .catch(() => {});
    loadFile("indices.json")
      .then((data) => {
        if (active) load(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [online, retry]);
  const choices = {
    ...Object.fromEntries(Object.entries(quotes).map(([k, v]) => [k, v.name])),
    ...defaults,
  };
  function save(next: typeof items) {
    localStorage.setItem("indexDisplay", JSON.stringify(next));
    set(next);
    choose(-1);
  }
  function current(id: string) {
    const latest = [live[id], cached?.find((q) => q.id === id), backup[id]]
      .filter((q): q is IndexSnapshot => !!q && q.at <= now + 60000)
      .sort((a, b) => b.at - a.at)[0];
    const daily = quotes[id];
    const useLive =
      latest &&
      (!daily ||
        latest.at >=
          Date.parse(
            daily.date +
              (id === "SOX"
                ? "T16:00:00-04:00"
                : id === "TX"
                  ? "T13:45:00+08:00"
                  : "T13:30:00+08:00"),
          ));
    return { latest, daily, useLive };
  }
  function overviewQuote(id: string) {
    const { latest, daily, useLive } = current(id);
    return useLive
      ? {
          ...latest,
          date: latest.delay.includes("僅提供日期")
            ? new Date(latest.at).toISOString().slice(0, 10)
            : time.format(latest.at),
        }
      : daily;
  }
  function sessionQuote(session: "日盤" | "夜盤") {
    const day = session === "日盤";
    const key = day ? "TX_DAY" : "TX_NIGHT";
    const recent = [
      live[key],
      backup[key],
      live.TX,
      backup.TX,
      cached?.find((r) => r.id === "TX"),
    ]
      .filter(
        (q): q is IndexSnapshot =>
          !!q && q.name.includes(session) && q.at <= now + 60000,
      )
      .sort((a, b) => b.at - a.at)[0];
    const close = day ? quotes.TX : undefined;
    if (
      close &&
      (!recent || Date.parse(close.date + "T13:45:00+08:00") > recent.at)
    )
      return { ...close, delay: "收盤" };
    return (
      recent && {
        ...recent,
        date: recent.delay.includes("僅提供日期")
          ? new Date(recent.at).toISOString().slice(0, 10)
          : time.format(recent.at),
      }
    );
  }
  return (
    <section>
      <div className="status">
        {!online
          ? "離線 · 已暫停更新"
          : !url && !linked
            ? "尚未連接指數 Worker · 使用備援或手動資料"
            : seconds
              ? "前景每 " + seconds + " 秒查詢 · 台北時間"
              : "手動更新 · 台北時間"}
        {online && (
          <button
            className="outline"
            disabled={busy}
            onClick={() => refresh((n) => n + 1)}
          >
            {busy ? "查詢中…" : "更新指數"}
          </button>
        )}
      </div>
      <MarketOverview
        online={online}
        retry={retry}
        data={overview}
        taiex={overviewQuote("TAIEX")}
        day={sessionQuote("日盤")}
        night={sessionQuote("夜盤")}
        sox={overviewQuote("SOX")}
        loading={overviewLoading || loading}
      />
      <Watchlist onConnect={() => refresh((n) => n + 1)} />
      <h2 className="index-custom-title">自訂追蹤指數</h2>
      <div className="index-grid">
        {items.map(({ id, label }, i) => {
          const level = levels?.find((v) => v.id === id);
          const { latest, daily, useLive } = current(id);
          const q = level
            ? {
                price: level.price,
                change: level.prev ? level.price - level.prev : null,
                percent: level.prev
                  ? (level.price / level.prev - 1) * 100
                  : null,
                name: choices[id] || id,
                source: "手動修正",
                date: new Date(level.at).toLocaleString("zh-TW"),
              }
            : useLive
              ? {
                  ...latest,
                  date: latest.delay.includes("僅提供日期")
                    ? new Date(latest.at).toISOString().slice(0, 10)
                    : time.format(latest.at),
                }
              : daily;
          return (
            <section key={i} className="card panel">
              {edit === i ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const key = String(f.get("index"));
                    const price = Number(f.get("price")),
                      prev = Number(f.get("prev"));
                    try {
                      if (price)
                        await db.indexLevels.put({
                          id: key,
                          price,
                          prev: prev || undefined,
                          at: new Date().toISOString(),
                        });
                      else if (key === id && level)
                        await db.indexLevels.delete(id);
                    } catch {
                      alert("無法儲存指數，請檢查裝置空間");
                      return;
                    }
                    const title = String(f.get("title")).trim();
                    save(
                      items.map((v, n) =>
                        n === i
                          ? {
                              id: key,
                              label:
                                !title || (title === label && key !== id)
                                  ? choices[key]
                                  : title,
                            }
                          : v,
                      ),
                    );
                  }}
                >
                  <label>
                    指數來源
                    <select
                      name="index"
                      defaultValue={id}
                      onChange={(e) => {
                        const v = levels?.find((x) => x.id === e.target.value);
                        const form = e.target.form!;
                        for (const k of ["price", "prev"] as const)
                          (
                            form.elements.namedItem(k) as HTMLInputElement
                          ).value = String(v?.[k] ?? "");
                      }}
                    >
                      {Object.entries(choices).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    顯示名稱
                    <input name="title" defaultValue={label} maxLength={24} />
                  </label>
                  <label>
                    手動點位
                    <input
                      name="price"
                      type="number"
                      min="0.01"
                      max="10000000000"
                      step="0.01"
                      inputMode="decimal"
                      defaultValue={level?.price}
                    />
                  </label>
                  <label>
                    比較基準（昨收或昨結，選填）
                    <input
                      name="prev"
                      type="number"
                      min="0.01"
                      max="10000000000"
                      step="0.01"
                      inputMode="decimal"
                      defaultValue={level?.prev}
                    />
                  </label>
                  <p>手動點位會持續覆蓋該指數，清空後儲存即可恢復日資料。</p>
                  <button
                    type="button"
                    className="outline"
                    onClick={() => choose(-1)}
                  >
                    取消
                  </button>{" "}
                  <button className="primary">儲存修改</button>
                </form>
              ) : (
                <>
                  <div className="flex justify-between items-center">
                    <h2>{label}</h2>
                    <button className="outline" onClick={() => choose(i)}>
                      修改
                    </button>
                  </div>
                  {q ? (
                    <>
                      <p>{q.name}</p>
                      <strong>{fmt(q.price)}</strong>
                      <b
                        className={
                          (q.change ?? 0) > 0
                            ? "up"
                            : (q.change ?? 0) < 0
                              ? "down"
                              : ""
                        }
                      >
                        {fmt(q.change, true)}　{fmt(q.percent, true)}
                        {q.percent !== null ? "%" : ""}
                      </b>
                      <p>
                        {q.source} · {q.date}
                      </p>
                      <p>
                        {level
                          ? "手動固定 · 清空點位恢復自動"
                          : useLive
                            ? latest.delay
                            : "盤後日資料 · 非即時"}
                        {!level && online && failed.includes(id)
                          ? " · 即時查詢未取得新資料"
                          : ""}
                        {!level &&
                        useLive &&
                        (!online || now - latest.at > 300000)
                          ? " · 非最新成交"
                          : ""}
                      </p>
                    </>
                  ) : (
                    <p>{loading ? "讀取中…" : "暫無資料 · " + id}</p>
                  )}
                  {sources[id] && (
                    <a
                      className="inline-block mt-3 underline underline-offset-4"
                      href={sources[id]}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      查看原始行情 ↗
                    </a>
                  )}
                </>
              )}
            </section>
          );
        })}
      </div>
      <button
        className="outline"
        onClick={async () => {
          if (levels?.length) {
            if (!confirm("一併清除所有手動指數點位？")) return;
            await db.indexLevels.clear();
          }
          save(Object.entries(defaults).map(([id, label]) => ({ id, label })));
        }}
      >
        恢復預設指數
      </button>
    </section>
  );
}
