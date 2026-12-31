import { subscribe } from "./stream";
import { stockRows } from "../scripts/feed";
import { fetchFeed } from "./feed";
import { quote as checkedQuote } from "./model";
import { RollingNumber } from "./RollingNumber";
import { useInstall } from "./useInstall";
import { Indices } from "./Indices";
import { Allocation } from "./Allocation";
import { Check, MoveHorizontal } from "lucide-react";
import { KeyPanel } from "./KeyPanel";
import { resume, configured, directQuotes, QuoteError } from "./fugle";
import { useState, useEffect, useMemo, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Wallet,
  Activity,
  ChartNoAxesCombined,
  Moon,
  Sun,
  RefreshCw,
  ImagePlus,
  Plus,
  Search,
  ArrowUpDown,
  ChevronDown,
  X,
  Eye,
  EyeOff,
  Clock3,
  Layers,
  Triangle,
  Upload,
  ChevronRight,
  Settings as Gear,
} from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import type Decimal from "decimal.js";
import {
  blank,
  positions,
  day,
  rate,
  sum,
  isTaiwan,
  D,
  type Row,
  type Entry,
} from "./model";
import { db, init, initial, remove } from "./db";
import {
  market,
  sample,
  state,
  stale,
  connect,
  endpoint,
  discover,
  withLocalBackup,
} from "./market";
import { Chart, Spark, fakePoints } from "./Chart";
import { Editor, type Form } from "./Editor";
import { Settings } from "./Settings";
import { read } from "./ocr";
import "./style.css";
const nav = ["投資總覽", "我的持股", "市場指數", "損益歷史"];
const icons = [LayoutDashboard, Wallet, Activity, ChartNoAxesCombined];
function pref(k: string, d: string) {
  return localStorage.getItem(k) || d;
}
function usePref(k: string, d: string) {
  const [v, s] = useState(pref(k, d));
  return [
    v,
    (x: string) => {
      localStorage.setItem(k, x);
      s(x);
    },
  ] as const;
}
const color = (n?: Decimal) => (n?.gt(0) ? "up" : n?.lt(0) ? "down" : "");
const fmt = (n?: Decimal, sign = false, min = 0) =>
  n
    ? (sign && n.gt(0) ? "+" : "") +
      n
        .toFixed(Math.max(min, Math.min(n.decimalPlaces(), 2)))
        .replace(/\B(?=(\d{3})+(?!\d))/g, ",")
    : "—";
const pct = (n?: Decimal) => (n ? fmt(n, true, 2) + "%" : "—");
const dt = (s: string | number) =>
  Date.parse(String(s)) === 0
    ? "截圖時間未知"
    : new Date(s).toLocaleString("zh-TW", { hour12: false });
function Logo({ s }: { s: string }) {
  const code = s.length > 4 ? s.replace(/^0+(?=\d)/, "") : s;
  return (
    <span className={"logo l" + s} aria-hidden="true">
      {code}
    </span>
  );
}
function App() {
  const install = useInstall();
  const [page, go] = useState(0),
    [dark, theme] = usePref("theme", "light"),
    [selected, choose] = usePref("portfolio", "main"),
    [seconds, change] = usePref("seconds", "30"),
    [sort, order] = usePref("sort", "預設排序");
  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark === "dark" ? "#192330" : "#ffffff");
  }, [dark]);
  const [direct, setDirect] = useState(configured);
  useEffect(() => {
    const clear = () => setDirect(false);
    window.addEventListener("stockpnl-disconnect", clear);
    return () => window.removeEventListener("stockpnl-disconnect", clear);
  }, []);
  const [modal, show] = useState(""),
    [form, edit] = useState<Form>(),
    [detail, view] = useState<Row>(),
    [hidden, hide] = useState(false),
    [range, zoom] = useState(0),
    [search, find] = useState(""),
    [open, toggle] = useState(false),
    [online, net] = useState(navigator.onLine),
    [message, msg] = useState(""),
    [busy, spin] = useState(false),
    [status, progress] = useState(""),
    [tick, clock] = useState(Date.now());
  const input = useRef<HTMLInputElement>(null),
    lock = useRef(false),
    batch = useRef(0);
  const [, connected] = useState(false);
  useEffect(() => {
    if (online)
      void discover().then((ok) => {
        if (ok) connected(true);
      });
  }, [online]);
  const data = useLiveQuery(async () => ({
    ps: await db.portfolios.toArray(),
    a: [...(await db.holdings.toArray()), ...(await db.transactions.toArray())],
    q: await db.priceCache.toArray(),
    days: await db.dailySnapshots.toArray(),
  }));
  const p = data?.ps.find((x) => x.id === selected) || data?.ps[0] || initial,
    unit = "TWD",
    demo =
      !!data &&
      !data.a.length &&
      data.ps.length === 1 &&
      p.id === "main" &&
      pref("display", "sample") === "sample";
  const actual = data?.a.filter((x) => x.p === p.id && isTaiwan(x.s)) || [];
  const { entries, quotes } = demo
    ? sample()
    : { entries: actual, quotes: data?.q || [] };
  const rows = positions(entries, quotes),
    value = sum(rows, "value"),
    today = sum(rows, "today"),
    total = sum(rows, "total"),
    prev = sum(rows, "prev"),
    invest = sum(rows, "invest");
  const feedUrl = useLiveQuery(async () => {
    const f = await db.feeds.get("quotes");
    return f ? (f.enabled ? f.url : "") : location.origin + "/api/quotes";
  });
  const symbols = [...new Set(actual.map((x) => x.s))].sort().join(",");
  const date = day(),
    allDays = (data?.days || [])
      .filter((x) => x.p === p.id && !x.c)
      .sort((a, b) => a.at - b.at);
  const daily = [
    ...new Map(allDays.map((x) => [x.date, x])).values(),
  ].reverse();
  const points = useMemo(
    () =>
      demo
        ? fakePoints(range, Number((range ? total : today) || 0))
        : allDays
            .filter((x) =>
              range
                ? x.at > tick - [0, 7, 30, 90, 365][range] * 86400000
                : x.date === date && x.today !== undefined,
            )
            .map((x) => ({
              at: Date.parse(
                new Date(x.at)
                  .toLocaleString("sv-SE", {
                    timeZone: "Asia/Taipei",
                  })
                  .replace(" ", "T") + "Z",
              ),
              value: Number(range ? x.total : x.today),
            })),
    [data, range, demo, p.id, tick],
  );
  const adjustment = rows.some(
      (r) =>
        r.adjust ||
        (r.q && !r.q.prev) ||
        (r.q?.prev &&
          +r.q.prev > 0 &&
          Math.abs(+r.q.price / +r.q.prev - 1) > 0.2),
    ),
    missing = rows.some((r) => !r.q && !r.qty.isZero()),
    expired = rows.some((r) => r.q && stale(r.q)),
    estimated = rows.some((r) => r.estimate || r.adjust);
  const last = rows.flatMap((r) => (r.q ? [r.q.at] : [])).sort()[0];
  const todayRate = rate(today, prev),
    totalRate = rate(total, invest);
  async function manual(s: string) {
    const price = prompt("手動現價")?.trim();
    if (!price) return;
    const prev = prompt("昨日收盤價（可留空）")?.trim();
    if (
      !/^\d{1,15}(\.\d{1,10})?$/.test(price) ||
      +price <= 0 ||
      (prev && (!/^\d{1,15}(\.\d{1,10})?$/.test(prev) || +prev <= 0))
    ) {
      alert("價格格式錯誤");
      return;
    }
    await db.priceCache.put({
      s,
      price,
      prev: prev || undefined,
      source: "手動輸入",
      delay: "手動",
      state: "未確認",
      at: new Date().toISOString(),
    });
    close();
  }
  const close = () => {
    show("");
    edit(undefined);
    view(undefined);
  };
  function editor(e?: Entry) {
    edit({ rows: [e || blank(p.id)], editing: !!e });
    show("edit");
  }
  async function refresh() {
    if (lock.current || !navigator.onLine) return;
    spin(true);
    lock.current = true;
    msg("");
    try {
      if (!symbols || demo) {
        await new Promise((r) => setTimeout(r, 450));
        clock(Date.now());
        return;
      }

      const codes = symbols.split(",");
      const board = feedUrl ? await fetchFeed(feedUrl).catch(() => ({})) : {};
      const list = stockRows(board).filter(q => codes.includes(q.s) && checkedQuote.safeParse(q).success);
      const rest = codes.filter(s => !list.some(q => q.s === s));
      if (rest.length) {
        try {
          list.push(...await withLocalBackup(rest, direct ? directQuotes(rest) : market.fetch(rest)));
        } catch (error) {
          if (!list.length) throw error;
        }
      }
      if (endpoint && list.some((q) => q.delay.includes("盤後")))
        msg("盤中報價不足，部分股票僅有盤後資料");
      batch.current = Date.now();
      await db.transaction("rw", db.priceCache, async () => {
        for (const q of list) {
          const old = await db.priceCache.get(q.s);
          if (
            !old ||
            old.at < q.at ||
            (old.at === q.at && q.source === "富果 Fugle")
          )
            await db.priceCache.put(q);
        }
      });
      if (list.length !== symbols.split(",").length)
        msg("部分代號無行情，保留快取或手動價");
    } catch (e) {
      msg(
        e instanceof QuoteError
          ? e.message
          : "行情讀取失敗或逾時，快取可能已過期",
      );
    } finally {
      lock.current = false;
      spin(false);
      clock(Date.now());
    }
  }
  useEffect(() => {
    function update() {
      net(navigator.onLine);
    }
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (!symbols || demo || !online || !+seconds || feedUrl !== location.origin + "/api/quotes") return;
    const codes = new Set(symbols.split(","));
    return subscribe(data => {
      const updates = stockRows(data).filter(q => codes.has(q.s) && checkedQuote.safeParse(q).success);
      if (!updates.length) return;
      void db.transaction("rw", db.priceCache, async () => {
        for (const q of updates) {
          const old = await db.priceCache.get(q.s);
          if (!old || old.at < q.at) await db.priceCache.put(q);
        }
      }).catch(() => {});
    });
  }, [symbols, demo, online, seconds, feedUrl]);
  useEffect(() => {
    batch.current = 0;
    if (feedUrl === undefined || !online || !symbols) {
      msg("");
      return;
    }
    refresh();
    if (+seconds) {
      const timer = setInterval(() => {
        if (!document.hidden) {
          clock(Date.now());
          if (
            feedUrl ||
            direct ||
            endpoint ||
            Date.now() - batch.current >= 600000
          )
            refresh();
        }
      }, +seconds * 1000);
      return () => clearInterval(timer);
    }
  }, [symbols, online, seconds, p.id, endpoint, direct, feedUrl]);
  useEffect(() => {
    if (
      demo ||
      !online ||
      !value ||
      !total ||
      expired ||
      missing ||
      !last ||
      day(new Date(last)) !== date
    )
      return;
    const at = Date.now();
    db.dailySnapshots.put({
      id: p.id + "-" + unit + "-" + Math.floor(at / 60000),
      p: p.id,
      c: false,
      date,
      at,
      value: value.toFixed(),
      total: total.toFixed(),
      today: today?.toFixed(),
    });
  }, [
    demo,
    unit,
    p.id,
    date,
    value?.toFixed(),
    today?.toFixed(),
    total?.toFixed(),
    last,
    online,
    expired,
    message,
  ]);
  async function upload(list: File[]) {
    if (!list.length || status) return;
    progress("載入本機辨識器…");
    show("loading");
    try {
      const result = await read(list, p.id, progress);
      if (result.rows.some((e) => e.side !== "持股")) {
        alert("偵測到買賣資料，請改用庫存截圖。");
        close();
        return;
      }
      edit({ ...result, files: list });
      show("edit");
    } catch (e) {
      alert("無法辨識，請更換圖片或手動輸入。" + String(e));
      close();
    } finally {
      progress("");
    }
  }
  useEffect(() => {
    function paste(e: ClipboardEvent) {
      if (!form && e.clipboardData?.files.length)
        upload([...e.clipboardData.files]);
    }
    function drop(e: DragEvent) {
      e.preventDefault();
      if (!form && e.dataTransfer?.files.length)
        upload([...e.dataTransfer.files]);
    }
    function prevent(e: DragEvent) {
      e.preventDefault();
    }
    window.addEventListener("paste", paste);
    window.addEventListener("drop", drop);
    window.addEventListener("dragover", prevent);
    return () => {
      window.removeEventListener("paste", paste);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragover", prevent);
    };
  }, [p.id, status, form]);
  useEffect(() => {
    if (!modal) return;
    const dialog = document.querySelector("dialog")!;
    dialog.showModal();
    return () => dialog.close();
  }, [modal]);
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!picker.current?.contains(e.target as Node)) toggle(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  if (!data) return <p>載入中…</p>;
  const visible = rows
    .filter((r) => r.qty.gt(0) || page === 1)
    .filter((r) => (r.s + r.name).toLowerCase().includes(search.toLowerCase()));
  if (sort === "股票代號") visible.sort((a, b) => a.s.localeCompare(b.s));
  else if (sort !== "預設排序") {
    const key =
      sort === "市值" ? "value" : sort === "今日損益" ? "today" : "total";
    visible.sort((a, b) => Number(b[key] || 0) - Number(a[key] || 0));
  }
  const portfolioMenu = (
    <div className="relative" ref={picker}>
      <button
        aria-expanded={open}
        className="portfolio"
        onClick={() => toggle(!open)}
      >
        <Layers size={16} />
        <span>{p.name}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="menu">
          {data.ps.map((x) => (
            <button
              key={x.id}
              aria-pressed={x.id === p.id}
              onClick={() => {
                choose(x.id);
                toggle(false);
                find("");
              }}
            >
              <span>{x.name}</span>
              {x.id === p.id && <Check size={16} />}
            </button>
          ))}
          <button
            onClick={async () => {
              const name = prompt("投資組合名稱")?.trim();
              if (name && name.length <= 64) {
                const id = crypto.randomUUID();
                await db.portfolios.add({ id, name });
                choose(id);
              }
              toggle(false);
            }}
          >
            <Plus size={16} />
            新增投資組合
          </button>
          {demo && (
            <button
              onClick={() => {
                localStorage.setItem("display", "empty");
                toggle(false);
              }}
            >
              關閉示範資料
            </button>
          )}
        </div>
      )}
    </div>
  );
  const add = (
    <button className="outline" onClick={() => editor()}>
      <Plus size={17} />
      手動新增
    </button>
  );
  const mask = (s: string) => (hidden ? "••••" : s);
  const actions = (e: Entry) => (
    <div className="flex gap-4">
      <button onClick={() => editor(e)}>編輯</button>
      <button
        className="up"
        onClick={async () => {
          if (confirm("確定刪除這筆紀錄？"))
            try {
              await remove(e);
              close();
            } catch (err) {
              alert(String(err));
            }
        }}
      >
        刪除
      </button>
    </div>
  );
  return (
    <div className={dark}>
      <header>
        <div className="wrap bar">
          <button className="brand" onClick={() => go(0)}>
            <img src={import.meta.env.BASE_URL + "stock-192.png"} />
            StockPnL
          </button>
          <nav data-page={page}>
            {nav.map((v, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={v}
                  aria-current={i === page ? "page" : undefined}
                  className={i === page ? "chosen" : ""}
                  onClick={() => {
                    go(i);
                    window.scrollTo(0, 0);
                    find("");
                    toggle(false);
                  }}
                >
                  <Icon size={18} />
                  {v}
                </button>
              );
            })}
          </nav>
          <div className="flex items-center gap-4 ml-auto">
            <button
              aria-label="切換主題"
              onClick={() => theme(dark === "dark" ? "light" : "dark")}
            >
              {dark === "dark" ? <Sun /> : <Moon />}
            </button>
            <button aria-label="設定" onClick={() => show("settings")}>
              <Gear />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className={page === 2 ? "heading market-heading" : "heading"}>
          <div className="flex items-center gap-4">
            <h1>{nav[page]}</h1>
            {page !== 2 && portfolioMenu}
          </div>
          {page === 2 && (
            <small>
              {!online
                ? "離線 · 已暫停更新"
                : Number(seconds)
                  ? "前景每 " + seconds + " 秒查詢 · 台北時間"
                  : "手動更新 · 台北時間"}
            </small>
          )}
          {page !== 2 && (
            <div className="flex gap-3">
              <button
                aria-label="更新行情"
                className="outline refresh"
                onClick={() => refresh()}
                disabled={!online || busy}
              >
                <RefreshCw size={17} className={busy ? "animate-spin" : ""} />
                更新行情
              </button>
              <button
                aria-label="匯入截圖"
                className="primary"
                onClick={() => show("upload")}
              >
                <ImagePlus size={18} />
                匯入截圖
              </button>
            </div>
          )}
        </div>
        {page !== 2 && (
          <>
            <div className="status">
              {demo && <span className="badge">模擬資料</span>}
              <span>
                <i />
                台股 {demo ? "交易中" : state() + "（估）"}
              </span>
              <span>
                <Clock3 size={14} />
                {demo ? "13:30:00" : last ? dt(last) : "尚無行情"} 更新
              </span>
              {!demo && (
                <span>
                  {[...new Set(rows.map((r) => r.q?.delay))]
                    .filter(Boolean)
                    .join(" / ")}
                </span>
              )}
              {!demo && !endpoint && !direct && !feedUrl && (
                <span>未連接盤中行情 · 設定可連接富果</span>
              )}
              {!demo && rows.some((r) => r.q?.source === "富果 Fugle") && (
                <span>
                  富果 · 最舊成交距今{" "}
                  {Math.max(
                    0,
                    Math.floor(
                      (tick -
                        Math.min(
                          ...rows
                            .filter((r) => r.q?.source === "富果 Fugle")
                            .map((r) => Date.parse(r.q!.at)),
                        )) /
                        1000,
                    ),
                  )}{" "}
                  秒
                </span>
              )}
              {direct && !demo && <span>富果直連已啟用</span>}
            </div>
            {(!online ||
              (!demo &&
                (expired ||
                  missing ||
                  estimated ||
                  message ||
                  adjustment))) && (
              <p className="warn">
                {!online
                  ? "離線 · 行情已過期，已暫停更新"
                  : message || (expired ? "行情已過期" : "")}{" "}
                {missing ? "行情不足，請補現價。" : ""}{" "}
                {adjustment
                  ? "請檢查除權息或分割，可編輯持股和手動昨收修正。"
                  : ""}{" "}
                {estimated ? "損益為估算，請核對基準日、交易及特殊事件。" : ""}
              </p>
            )}
          </>
        )}
        {page === 0 && (
          <section className="card hero">
            <div className="summary">
              <div className="flex items-center justify-between">
                <div className="flex gap-2 items-center">
                  總持股市值
                  <button aria-label="切換金額" onClick={() => hide(!hidden)}>
                    {hidden ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                <small>新台幣 TWD</small>
              </div>
              <strong>
                <RollingNumber>{mask(fmt(value))}</RollingNumber>
              </strong>
              {[
                ["今日損益", today, todayRate],
                ["累計損益", total, totalRate],
              ].map(([label, v, r]) => (
                <div className="metric" key={String(label)}>
                  <span>{String(label)}</span>
                  <b className={color(v as Decimal)}>
                    <RollingNumber>
                      {mask(fmt(v as Decimal, true))}
                    </RollingNumber>
                  </b>
                  <em className={color(r as Decimal)}>
                    {r && <Triangle size={9} fill="currentColor" />}
                    {mask(pct((r as Decimal)?.abs()).replace("+", ""))}
                  </em>
                </div>
              ))}
            </div>
            <div className="trend">
              <div className="flex justify-between items-center">
                <h3>{range ? "累計" : "當日"}損益走勢</h3>
                <div className="ranges">
                  {["1日", "1週", "1月", "3月", "1年"].map((x, i) => (
                    <button
                      key={x}
                      className={i === range ? "selected" : ""}
                      onClick={() => zoom(i)}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </div>
              {!hidden && (
                <Chart points={points} range={range} dark={dark === "dark"} />
              )}
            </div>
          </section>
        )}
        {page === 1 && !hidden && (
          <Allocation
            key={p.id + unit}
            rows={rows}
            total={fmt(value)}
            profit={fmt(today, true)}
            unit={unit}
          />
        )}
        {page <= 1 && (
          <section className="card holdings">
            <div className="tools">
              <h2>
                持股清單<small>{visible.length}</small>
              </h2>
              <div className="search">
                <Search size={17} />
                <input
                  placeholder="搜尋股票名稱或代號"
                  value={search}
                  onChange={(x) => find(x.target.value)}
                />
              </div>
              <label className="sort">
                <ArrowUpDown size={16} />
                <select
                  aria-label="排序"
                  value={sort}
                  onChange={(x) => order(x.target.value)}
                >
                  {["預設排序", "股票代號", "市值", "今日損益", "累計損益"].map(
                    (x) => (
                      <option key={x}>{x}</option>
                    ),
                  )}
                </select>
                <ChevronDown size={14} />
              </label>
              {add}
            </div>
            {page === 1 && (
              <div className="swipe">
                <div className="scroll-track" aria-hidden="true" />
                <MoveHorizontal size={16} />
                左右滑動查看更多欄位
              </div>
            )}
            <div
              key={page + unit + p.id}
              className={page === 1 ? "ledger wide" : "ledger"}
              role="region"
              aria-label="持股明細"
              tabIndex={page === 1 ? 0 : undefined}
            >
              <div className="tr th">
                {[
                  "股票名稱",
                  "持有股數",
                  "平均成本",
                  "目前股價",
                  demo && page === 0 ? "日內走勢" : "昨日收盤",
                  "今日損益",
                  "累計損益",
                  "持股市值",
                  ...(page === 1
                    ? ["持股成本", "未實現損益", "已實現損益"]
                    : []),
                  "",
                ].map((x) => (
                  <span key={x}>{x}</span>
                ))}
              </div>
              {visible.map((r) => {
                const i = entries.findIndex((x) => x.s === r.s),
                  delta = r.q?.prev ? D(r.q.price).sub(r.q.prev) : undefined;
                return (
                  <button
                    className="tr row"
                    key={r.s}
                    onClick={() => {
                      view(r);
                      show("detail");
                    }}
                  >
                    <span className="stock">
                      <Logo s={r.s} />
                      <b>
                        {r.name}
                        <small>{r.s}</small>
                      </b>
                    </span>
                    <span>
                      {mask(
                        Number(r.qty).toLocaleString("en-US", {
                          maximumFractionDigits: 10,
                        }),
                      )}
                    </span>
                    <span>{mask(fmt(r.avg, false, 2))}</span>
                    <span className={color(delta)}>
                      <QuotePrice
                        value={r.q ? fmt(D(r.q.price), false, 2) : "—"}
                      />
                      <small>
                        {pct(rate(delta, r.q?.prev ? D(r.q.prev) : undefined))}
                      </small>
                    </span>
                    <span>
                      {demo && page === 0 ? (
                        <Spark i={i} down={!!r.today?.lt(0)} />
                      ) : r.q?.prev ? (
                        fmt(D(r.q.prev), false, 2)
                      ) : (
                        "—"
                      )}
                    </span>
                    <span className={color(r.today)}>
                      {mask(fmt(r.today, true))}
                      <small>{mask(pct(rate(r.today, r.prev)))}</small>
                    </span>
                    <span className={color(r.total)}>
                      {mask(fmt(r.total, true))}
                      <small>{mask(pct(rate(r.total, r.invest)))}</small>
                    </span>
                    <span>
                      {mask(fmt(r.value))}
                      {page === 1 && (
                        <small className="quickQty">
                          {mask(
                            Number(r.qty).toLocaleString("en-US", {
                              maximumFractionDigits: 10,
                            }) + " 股",
                          )}
                        </small>
                      )}
                    </span>
                    {page === 1 && (
                      <>
                        <span>{mask(fmt(r.avg.mul(r.qty)))}</span>
                        <span className={color(r.unreal)}>
                          {mask(fmt(r.unreal, true))}
                        </span>
                        <span className={color(r.real)}>
                          {mask(fmt(r.real, true))}
                        </span>
                      </>
                    )}
                    <ChevronRight size={16} />
                  </button>
                );
              })}
              {!visible.length && (
                <p className="empty">
                  {search
                    ? "沒有符合的股票"
                    : "目前沒有持股，請匯入截圖或手動新增。"}
                </p>
              )}
            </div>
          </section>
        )}
        {page === 2 && (
          <Indices
            feedUrl={feedUrl}
            seconds={Number(seconds)}
            online={online}
            openSettings={() => show("settings")}
          />
        )}
        {page === 3 && (
          <section className="card panel">
            <h2>每日損益</h2>
            <p>
              已實現{" "}
              <RollingNumber>{fmt(sum(rows, "real"), true)}</RollingNumber>
              　未實現{" "}
              <RollingNumber>{fmt(sum(rows, "unreal"), true)}</RollingNumber>
            </p>
            {daily.map((x) => (
              <article key={x.id}>
                <b>{x.date}</b>市值 {x.value}　當日 {x.today || "—"}　累計{" "}
                {x.total}
              </article>
            ))}
            {!daily.length && <p>有可用行情後將在此裝置記錄損益。</p>}
          </section>
        )}
        <footer>
          資料僅儲存於此裝置，請定期備份。　
          <a
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noreferrer"
          >
            TradingView Lightweight Charts™ © TradingView, Inc.
          </a>
        </footer>
      </main>
      <input
        hidden
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        onChange={(e) => {
          upload([...(e.target.files || [])]);
          e.target.value = "";
        }}
      />
      {modal && (
        <dialog onCancel={(e) => (status ? e.preventDefault() : close())}>
          {!status && (
            <button aria-label="關閉" className="close" onClick={close}>
              <X />
            </button>
          )}
          {modal === "settings" && (
            <>
              <KeyPanel changed={() => setDirect(configured())} />
              <Settings seconds={seconds} change={change} install={install} />
              <h3>選用代理設定（富果直連免填）</h3>
              <p>
                連接自有 MIS 或富果 Worker 後僅傳股票代號。此處不要填 API
                金鑰。本次連線在重整後重設。
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  try {
                    connect(
                      String(
                        new FormData(e.currentTarget).get("worker"),
                      ).trim(),
                    );
                    close();
                  } catch (err) {
                    alert(String(err));
                  }
                }}
              >
                <label>
                  行情 Worker 網址
                  <input
                    name="worker"
                    defaultValue={endpoint}
                    placeholder="https://stock.example.workers.dev"
                  />
                </label>
                <button className="primary">套用行情來源</button>
              </form>
            </>
          )}
          {modal === "loading" && <p>{status}</p>}
          {modal === "upload" && (
            <>
              <h2>匯入截圖</h2>
              <button className="drop" onClick={() => input.current?.click()}>
                <Upload size={32} />
                選擇圖片、拖曳或貼上截圖<small>JPG、PNG、WebP · 可多選</small>
              </button>
              <label>
                或匯入庫存 TSV（代號、名稱、股數、均價、市價、損益）
                <input
                  type="file"
                  accept=".tsv"
                  onChange={async (ev) => {
                    const f = ev.target.files?.[0];
                    if (!f) return;
                    try {
                      if (f.size > 1000000) throw Error();
                      const prices: Record<string, string> = {};
                      const rows = (await f.text())
                        .trim()
                        .split(/\r?\n/)
                        .map((line) => {
                          const a = line.split("\t");
                          if (a.length !== 6 || !/^\d+(\.\d+)?$/.test(a[4]))
                            throw Error();
                          const [s, name, qty, cost, v, broker] = a,
                            e = { ...blank(p.id), s, name, qty, cost, broker };
                          prices[e.id] = v;
                          return e;
                        });
                      edit({
                        rows,
                        prices,
                        files: [],
                        texts: ["庫存清單，請核對代號和數量"],
                      });
                      show("edit");
                    } catch {
                      alert("無法讀取庫存 TSV");
                    }
                  }}
                />
              </label>
              <p>僅在裝置辨識，預設不保留原圖。確認後將寫入「{p.name}」。</p>
              {add}
            </>
          )}
          {form && modal === "edit" && (
            <Editor
              form={form}
              close={() => {
                localStorage.setItem("display", "empty");

                close();
              }}
            />
          )}
          {detail && modal === "detail" && (
            <>
              <h2>
                {detail.name} · {detail.s}
              </h2>
              <p>
                {detail.q?.source} {detail.q?.delay} {detail.q?.state}{" "}
                {detail.q && dt(detail.q.at)}
              </p>
              <div className="fields">
                {Object.entries({
                  持有股數: detail.qty.toFixed(),
                  平均成本: fmt(detail.avg),
                  現價: detail.q?.price,
                  昨日收盤: detail.q?.prev,
                  開盤: detail.q?.open,
                  最高: detail.q?.high,
                  最低: detail.q?.low,
                  漲跌: detail.q?.prev
                    ? fmt(D(detail.q.price).sub(detail.q.prev), true)
                    : "",
                  市值: fmt(detail.value),
                  今日損益: fmt(detail.today, true),
                  累計損益: fmt(detail.total, true),
                  報酬率: pct(rate(detail.total, detail.invest)),
                  已實現: fmt(detail.real, true),
                  未實現: fmt(detail.unreal, true),
                  券商未實現: detail.h?.broker,
                  特殊事件: detail.h?.note,
                }).map(([k, v]) => (
                  <div key={k}>
                    {k}　<b>{v || "—"}</b>
                  </div>
                ))}
              </div>
              {!demo && (
                <button className="outline" onClick={() => manual(detail.s)}>
                  更新手動價格
                </button>
              )}
              {demo ? (
                <p>模擬資料不會寫入帳本。</p>
              ) : (
                actual
                  .filter((e) => e.s === detail.s)
                  .map((e) => (
                    <article key={e.id}>
                      {e.side} {e.date} {actions(e)}
                    </article>
                  ))
              )}
              {add}
            </>
          )}
        </dialog>
      )}
    </div>
  );
}
Promise.all([init(), resume()])
  .then(() => createRoot(document.getElementById("root")!).render(<App />))
  .catch(() => alert("無法開啟本機資料庫，請確認瀏覽器儲存權限"));

function QuotePrice({ value }: { value: string }) {
  const node = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);
  useEffect(() => {
    const changed = previous.current !== value;
    previous.current = value;
    if (
      changed &&
      value !== "—" &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      node.current?.animate([{ opacity: 0.45 }, { opacity: 1 }], 320);
    }
  }, [value]);
  return <span ref={node}>{value}</span>;
}
