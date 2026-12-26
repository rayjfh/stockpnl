import { useState, useEffect, useRef } from "react";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Maximize2,
  Minimize2,
  X,
  Settings2,
  Plus,
  RefreshCw,
} from "lucide-react";
import Decimal from "decimal.js";
import { z } from "zod";
import names from "./names.json";
import { connected, pair, unpair } from "./feed";
import { readQuotes, type Rows } from "./watchQuotes";
import "./watchlist.css";

const labels: Record<string, string> = {
  ...names,
  t00: "加權指數",
  TXF: "台指期",
  "^SOX": "費城半導體",
  "^GSPC": "標普 500",
  "^DJI": "道瓊工業",
  "^IXIC": "那斯達克",
  "^VIX": "美股 VIX",
  AAPL: "Apple",
  TSM: "台積電 ADR",
  NVDA: "NVIDIA",
  MSFT: "Microsoft",
  TSLA: "Tesla",
  QQQ: "Invesco QQQ",
  SPY: "SPDR S&P 500",
  VOO: "Vanguard S&P 500",
};
const tw = /^(?:\d{4}|00\d{2,4}[A-Z]?|\d{4}[A-Z]{1,2}|t00|TXF)$/;
const us = /^(?:[A-Z]{1,6}(?:\.[A-Z])?|\^(?:SOX|GSPC|DJI|IXIC|VIX))$/;
const list = z
  .array(z.object({ s: z.string(), wide: z.boolean(), name: z.string() }))
  .max(32);
type Tile = z.infer<typeof list>[number];
const fmt = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 4 });
const clock = new Intl.DateTimeFormat("zh-TW", {
  timeZone: "Asia/Taipei",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function stored(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function chart(points: number[]) {
  if (points.length < 2) return null;
  const low = Math.min(...points),
    span = Math.max(...points) - low;
  return (
    <svg
      aria-label="最近報價走勢"
      viewBox="0 0 160 36"
      preserveAspectRatio="none"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        points={points
          .map((p, i) =>
            [
              (160 * i) / (points.length - 1),
              span ? 33 - (30 * (p - low)) / span : 18,
            ].join(","),
          )
          .join(" ")}
      />
    </svg>
  );
}
export function Watchlist({
  board = false,
  onConnect,
}: {
  board?: boolean;
  onConnect?: () => void;
}) {
  const [region, regionSet] = useState("台股");
  const [group, groupSet] = useState("自選");
  const prefix = "watch-v1-" + (board ? "board" : "stock") + "-" + region;
  const extras = z.array(z.string()).safeParse(stored(prefix)).data ?? [];
  const choices = ["自選", ...extras];
  return (
    <div className="watch">
      <div className="watch-line">
        <h2>自選行情</h2>
        <div className="watch-tabs">
          {["台股", "美股"].map((r) => (
            <button
              key={r}
              aria-pressed={region === r}
              onClick={() => {
                regionSet(r);
                groupSet("自選");
              }}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      <div className="watch-groups">
        {choices.map((g) => (
          <button
            key={g}
            aria-pressed={g === group}
            onClick={() => groupSet(g)}
          >
            {g}
          </button>
        ))}
        <button
          onClick={() => {
            const g = prompt("新群組名稱")?.trim().slice(0, 16);
            if (g && !choices.includes(g)) {
              localStorage.setItem(prefix, JSON.stringify([...extras, g]));
              groupSet(g);
            }
          }}
        >
          <Plus size={16} />
          群組
        </button>
      </div>
      <Tiles
        key={prefix + ":" + group}
        storage={prefix + ":" + group}
        defaults={
          group === "自選"
            ? region === "台股"
              ? board
                ? ["t00", "TXF", "2330", "0050"]
                : ["2330", "0050"]
              : board
                ? ["^SOX", "^GSPC", "AAPL", "NVDA"]
                : ["AAPL", "NVDA"]
            : []
        }
        taiwan={region === "台股"}
        onConnect={onConnect}
        removeGroup={
          group === "自選"
            ? undefined
            : () => {
                if (confirm("移除「" + group + "」群組及其自選項目？")) {
                  localStorage.removeItem(prefix + ":" + group);
                  localStorage.setItem(
                    prefix,
                    JSON.stringify(extras.filter((x) => x !== group)),
                  );
                  groupSet("自選");
                }
              }
        }
      />
      <a href={import.meta.env.BASE_URL + (board ? "#market" : "board.html")}>
        {board ? "返回 StockPnL 市場指數" : "開啟獨立盤勢站"} ↗
      </a>
    </div>
  );
}
function Tiles({
  storage,
  defaults,
  taiwan,
  onConnect,
  removeGroup,
}: {
  storage: string;
  defaults: string[];
  taiwan: boolean;
  onConnect?: () => void;
  removeGroup?: () => void;
}) {
  const [items, set] = useState<Tile[]>(
    () =>
      list.safeParse(stored(storage)).data ??
      defaults.map((s) => ({ s, name: "", wide: false })),
  );
  const [linked, link] = useState(connected);
  const [edit, editing] = useState(false),
    [input, type] = useState(""),
    [error, warn] = useState(""),
    [status, report] = useState("");
  const [rows, show] = useState<Rows>({}),
    [retry, reload] = useState(0),
    [busy, spin] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const codes = items
    .map((x) => x.s)
    .sort()
    .join(",");
  useEffect(() => {
    let active = true,
      running = false;
    async function update() {
      if (document.hidden || running || !codes) return;
      if (!navigator.onLine) {
        report("離線 · 保留上次報價");
        return;
      }
      running = true;
      spin(true);
      try {
        const result = await readQuotes(codes.split(","), linked);
        if (!active) return;
        show((old) => {
          const next: Rows = {};
          for (const [s, q] of Object.entries(result.rows)) {
            const last = old[s];
            if (last && last.at > q.at) {
              next[s] = last;
              continue;
            }
            const history = last?.source === q.source ? last.points : [];
            next[s] = {
              ...q,
              points: q.points.length
                ? q.points
                : last?.at === q.at && history.length
                  ? history
                  : [...history, q.price].slice(-60),
            };
          }
          return next;
        });
        report(
          result.failed
            ? "共用服務未回應"
            : Object.keys(result.rows).length < codes.split(",").length
              ? linked
                ? "部分代號無來源"
                : "連接共用服務可查更多代號"
              : "",
        );
      } finally {
        running = false;
        if (active) spin(false);
      }
    }
    spin(false);
    void update();
    const timer = setInterval(update, linked ? 15000 : 60000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
    };
  }, [codes, linked, retry]);
  function save(next: Tile[]) {
    localStorage.setItem(storage, JSON.stringify(next));
    set(next);
    warn("");
  }
  function move(i: number, to: number) {
    if (to < 0 || to >= items.length || i === to) return;
    const next = items.slice();
    next.splice(to, 0, ...next.splice(i, 1));
    save(next);
  }
  const allowed = (s: string) =>
    taiwan ? tw.test(s) : us.test(s) && s !== "TXF";
  const query = input.trim().toUpperCase();
  const options = query
    ? Object.keys(labels)
        .filter(
          (s) =>
            allowed(s) &&
            (s.toUpperCase().startsWith(query) ||
              labels[s].toUpperCase().includes(query)),
        )
        .slice(0, 5)
    : [];
  function add(s: string) {
    if (!allowed(s))
      return warn("請輸入有效的" + (taiwan ? "台股" : "美股") + "代號");
    if (items.some((t) => t.s === s)) return warn("已在群組中");
    if (items.length >= 32) return warn("每組最多 32 檔");
    save([...items, { s, name: "", wide: false }]);
    type("");
  }
  return (
    <>
      <form
        className="watch-line"
        onSubmit={(e) => {
          e.preventDefault();
          add(
            query === "T00" && taiwan
              ? "t00"
              : (options.find((s) => labels[s].toUpperCase() === query) ??
                  (!allowed(query) && options.length === 1
                    ? options[0]
                    : query)),
          );
        }}
      >
        <input
          aria-label="搜尋自選股"
          placeholder={taiwan ? "代號或名稱，如 2330" : "代號或名稱，如 AAPL"}
          value={input}
          maxLength={32}
          onChange={(e) => {
            type(e.target.value);
            warn("");
          }}
        />
        <button className="add-watch" aria-label="加入自選">
          <Plus size={20} />
        </button>
        <button type="button" onClick={() => editing(!edit)}>
          {edit ? "完成" : "編輯"}
        </button>
      </form>
      {options.length > 0 && (
        <div className="watch-groups">
          {options.map((s) => (
            <button key={s} onClick={() => add(s)}>
              {s} {labels[s]}
            </button>
          ))}
        </div>
      )}
      <div role="status" className="watch-line">
        <small>{error || status || "台北時間"}</small>
        <button
          aria-label="更新自選"
          disabled={busy}
          onClick={() => reload(retry + 1)}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <div className="watch-grid">
        {items.map(({ s, name, wide }, i) => {
          const q = rows[s],
            delta = q?.prev ? new Decimal(q.price).minus(q.prev) : null,
            sign = delta?.gt(0) ? "+" : "";
          return (
            <div
              data-tile={i}
              key={s}
              className={"watch-tile" + (wide ? " wide" : "")}
            >
              <strong>{name || labels[s] || s}</strong>
              <small>{s}</small>
              <div
                style={{
                  color:
                    !delta || delta.isZero()
                      ? "var(--ink)"
                      : delta.gt(0)
                        ? "var(--red)"
                        : "var(--green)",
                }}
              >
                <b>{q ? fmt.format(q.price) : "—"}</b>
                <div>
                  {delta && q.prev
                    ? sign +
                      delta.toDecimalPlaces(4).toString() +
                      " · " +
                      sign +
                      delta.div(q.prev).mul(100).toFixed(2) +
                      "%"
                    : q
                      ? "無昨收"
                      : "尚無報價"}
                </div>
                {q && chart(q.points)}
              </div>
              {q && (
                <small>
                  {clock.format(q.at)} 台北
                  <br />
                  {q.source} · {q.delay}
                </small>
              )}
              {edit && (
                <div className="watch-actions">
                  <button
                    aria-label="拖曳排序"
                    style={{ touchAction: "none" }}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      drag.current = { x: e.clientX, y: e.clientY };
                    }}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (!d) return;
                      const el =
                        e.currentTarget.closest<HTMLElement>("[data-tile]")!;
                      el.style.transform =
                        "translate(" +
                        (e.clientX - d.x) +
                        "px," +
                        (e.clientY - d.y) +
                        "px)";
                      el.style.zIndex = "2";
                    }}
                    onLostPointerCapture={(e) => {
                      drag.current = null;
                      e.currentTarget
                        .closest("[data-tile]")
                        ?.removeAttribute("style");
                    }}
                    onPointerUp={(e) => {
                      const el =
                        e.currentTarget.closest<HTMLElement>("[data-tile]")!;
                      el.removeAttribute("style");
                      drag.current = null;
                      const to = document
                        .elementFromPoint(e.clientX, e.clientY)
                        ?.closest<HTMLElement>("[data-tile]");
                      if (to && to.parentElement === el.parentElement)
                        move(i, Number(to.dataset.tile));
                    }}
                  >
                    <GripVertical />
                  </button>
                  <button aria-label="往前" onClick={() => move(i, i - 1)}>
                    <ArrowUp />
                  </button>
                  <button aria-label="往後" onClick={() => move(i, i + 1)}>
                    <ArrowDown />
                  </button>
                  <button
                    aria-label="切換寬度"
                    onClick={() =>
                      save(
                        items.map((t) =>
                          t.s === s ? { ...t, wide: !wide } : t,
                        ),
                      )
                    }
                  >
                    {wide ? <Minimize2 /> : <Maximize2 />}
                  </button>
                  <button
                    onClick={() => {
                      const n = prompt("自訂名稱", name || labels[s] || s);
                      if (n !== null)
                        save(
                          items.map((t) =>
                            t.s === s
                              ? { ...t, name: n.trim().slice(0, 24) }
                              : t,
                          ),
                        );
                    }}
                  >
                    改名
                  </button>
                  <button
                    aria-label={"移除 " + s}
                    onClick={() => save(items.filter((t) => t.s !== s))}
                  >
                    <X />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!items.length && <p>輸入代號加入第一檔自選股</p>}
      {edit && removeGroup && <button onClick={removeGroup}>移除群組</button>}
      <details>
        <summary>
          <Settings2 size={17} />
          共用行情服務 · {linked ? "已設定" : "未連接"}
        </summary>
        {linked ? (
          <button
            onClick={() => {
              unpair();
              link(false);
              show({});
              onConnect?.();
            }}
          >
            中斷連線
          </button>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                await pair(
                  String(f.get("url")).trim(),
                  String(f.get("token")).trim(),
                );
                link(true);
                warn("");
                onConnect?.();
              } catch {
                warn("連線失敗，請檢查 Workers 網址和存取碼");
              }
            }}
          >
            <input
              name="url"
              required
              type="url"
              placeholder="https://名稱.帳號.workers.dev"
              aria-label="行情服務網址"
            />
            <input
              name="token"
              required
              type="password"
              autoComplete="off"
              placeholder="存取碼（限本分頁）"
              aria-label="行情存取碼"
            />
            <button>連接服務</button>
          </form>
        )}
      </details>
    </>
  );
}
