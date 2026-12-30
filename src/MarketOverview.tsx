import { RollingNumber } from "./RollingNumber";
import type { localVix } from "../scripts/feed";
import { closingReports, greedIndex, markets, type Scope } from "./breadth";
import { useBreadth } from "./useBreadth";
import { Margin } from "./Margin";
import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";

const dated = z.object({ date: z.string() });
const quote = dated.extend({
  price: z.number(),
  change: z.number().nullable(),
  percent: z.number().nullable(),
});
const vixSchema = dated.extend({
  price: z.number().positive(),
  history: z.array(z.number().positive()),
  backup: z.boolean().optional(),
});
function cachedVix() {
  try {
    return vixSchema.safeParse(
      JSON.parse(localStorage.getItem("taifex-vix") ?? "null"),
    ).data;
  } catch {
    return undefined;
  }
}
export const marketOverview = closingReports.extend({
  margin: z.unknown().optional(),
  otc: quote.optional(),
  vix: vixSchema.optional().catch(undefined),
  funds: dated
    .extend({
      foreign: z.number(),
      trust: z.number(),
      dealer: z.number(),
      total: z.number(),
      fiveDay: z.number().nullable(),
    })
    .optional(),
  taiexHistory: z.array(dated.extend({ price: z.number() })).optional(),
});

type Quote = z.infer<typeof quote>;
const number = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });
const points = new Intl.NumberFormat("zh-TW", {
  maximumFractionDigits: 0,
  signDisplay: "exceptZero",
  useGrouping: false,
});
const rate = new Intl.NumberFormat("zh-TW", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});
const signed = new Intl.NumberFormat("zh-TW", {
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});
const color = (n: number | null) =>
  n === null || n === 0 ? "" : n > 0 ? "up" : "down";
const billions = (n: number) => signed.format(n / 100_000_000) + " 億元";

function Tile({
  title,
  className = "",
  date,
  children,
}: {
  title: string;
  className?: string;
  date?: string;
  children: ReactNode;
}) {
  return (
    <section className={`card panel overview-tile ${className}`}>
      <div className="overview-tile-heading">
        <h3>{title}</h3>
        <small>{date}</small>
      </div>
      {children}
    </section>
  );
}

function History({
  values,
  intraday,
  times,
}: {
  times?: number[];
  values: number[];
  intraday?: boolean;
}) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  const points = values.map((value, index) => {
    const fraction = times
      ? (times[index] - times[0]) / (times[times.length - 1] - times[0])
      : index / (values.length - 1);
    const x = 2 + fraction * 116;
    const y = span ? 29 - (26 * (value - min)) / span : 16;
    return x + "," + y;
  });
  const change = values[values.length - 1] - values[0];
  return (
    <svg
      className={"overview-history " + color(change)}
      viewBox="0 0 120 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={
        times
          ? "台指期盤中走勢"
          : intraday
            ? "台指 VIX 盤中走勢"
            : `近 ${values.length} 日收盤，${values.join("、")}`
      }
    >
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Indicator({ value, label }: { value: number; label: string }) {
  const max = Math.max(100, Math.ceil(value / 50) * 50);
  return (
    <>
      <div
        className="indicator-scale"
        role="meter"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <i style={{ left: (100 * value) / max + "%" }} />
      </div>
      <div className="indicator-ticks" aria-hidden="true">
        <span>0</span>
        <span>{max / 2}</span>
        <span>{max}</span>
      </div>
    </>
  );
}

export function MarketOverview({
  data,
  feedVix,
  online,
  retry,
  taiex,
  futures,
  futurePoints,
  loading,
  seconds,
  openSettings,
  refreshControl,
}: {
  feedVix?: ReturnType<typeof localVix>;
  refreshControl: ReactNode;
  seconds: number;
  openSettings: () => void;
  data?: z.infer<typeof marketOverview>;
  online: boolean;
  retry: number;
  taiex?: Quote;
  futures?: Quote;
  futurePoints?: [number, number][];
  loading: boolean;
}) {
  const [saved, setSaved] = useState(cachedVix);
  const fresh = data?.vix;
  useEffect(() => {
    if (!fresh || fresh.date < (saved?.date ?? "")) return;
    setSaved(fresh);
    try {
      localStorage.setItem("taifex-vix", JSON.stringify(fresh));
    } catch {
      /* Memory copy remains available. */
    }
  }, [fresh, saved?.date]);
  const closingVix =
    saved && saved.date > (fresh?.date ?? "")
      ? { ...saved, backup: true }
      : fresh;
  const intraday =
    feedVix && feedVix.date >= (closingVix?.date ?? "") ? feedVix : undefined;
  const vix = intraday ?? closingVix;
  const { funds, otc, taiexHistory } = data ?? {};
  const { boards, direct, messages } = useBreadth(data, online, seconds, retry);
  const [selection, select] = useState<Scope>();
  const scope =
    selection ??
    (boards.all ? "all" : boards.TSE ? "TSE" : boards.OTC ? "OTC" : "all");
  const breadth = boards[scope];
  const message = messages[scope];
  const marketName = scope === "all" ? "上市櫃" : markets[scope];
  const stamp = breadth?.at
    ? new Date(breadth.at).toLocaleTimeString("zh-TW", {
        timeZone: "Asia/Taipei",
        hourCycle: "h23",
      })
    : "";
  const stale =
    breadth?.at && Date.now() - breadth.at > Math.max(90000, seconds * 2000);
  const source =
    scope === "all"
      ? "證交所＋櫃買中心"
      : scope === "TSE"
        ? "證交所"
        : "櫃買中心";
  const missing = (
    <p className="overview-muted">{loading ? "讀取市場資料…" : "暫無資料"}</p>
  );
  const total = breadth ? breadth.up + breadth.flat + breadth.down : 0;
  const counts = breadth
    ? [
        { label: "上漲", value: breadth.up, tone: "up" },
        { label: "平盤", value: breadth.flat, tone: "" },
        { label: "下跌", value: breadth.down, tone: "down" },
      ]
    : [];
  const sentiment = breadth ? greedIndex(breadth) : null;
  const indices = [
    {
      label: "加權指數",
      quote: taiex,
      history: taiexHistory?.map(({ price }) => price) ?? [],
    },
    {
      label: "台指期近月",
      quote: futures,
      history: futurePoints?.map(([, price]) => price) ?? [],
      times: futurePoints?.map(([t]) => t),
    },
    { label: "櫃買指數", quote: otc, history: [] },
  ];
  return (
    <section className="market-overview" aria-label="台股市場概覽">
      <div className="overview-heading">
        <h2>台股市場概覽</h2>
        {refreshControl}
      </div>
      <div className="overview-quotes">
        {indices.map(({ label, quote, history, times }) => (
          <Tile key={label} title={label} date={quote?.date}>
            {quote ? (
              <>
                <strong className={color(quote.change)}>
                  <RollingNumber>
                    {(label === "加權指數" ? whole : number).format(
                      quote.price,
                    )}
                  </RollingNumber>
                </strong>
                <p className={"quote-move " + color(quote.change)}>
                  <span>
                    {quote.change === null
                      ? "—"
                      : (label === "櫃買指數" ? signed : points).format(
                          quote.change,
                        )}
                  </span>
                  {quote.percent !== null && (
                    <span>{rate.format(quote.percent)}%</span>
                  )}
                </p>
                <History values={history} times={times} />
              </>
            ) : (
              missing
            )}
          </Tile>
        ))}
      </div>
      <Tile
        className="breadth-card"
        title="漲跌家數"
        date={
          breadth &&
          (breadth.at
            ? breadth.date.slice(5).replace("-", "/") + " " + stamp
            : "盤後 · " + breadth.date)
        }
      >
        <div
          data-scope={scope}
          className="breadth-scope"
          role="group"
          aria-label="漲跌家數市場"
        >
          {(Object.keys(markets) as Scope[]).map((key) => (
            <button
              key={key}
              aria-pressed={key === scope}
              onClick={() => select(key)}
            >
              {markets[key]}
            </button>
          ))}
        </div>
        {breadth && total ? (
          <>
            <dl
              key={scope}
              className="overview-values breadth-values"
              aria-label={marketName + "漲跌家數"}
            >
              {counts.map(({ label, value, tone }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className={tone}>
                    <RollingNumber>{number.format(value)}</RollingNumber>
                    <small>{((100 * value) / total).toFixed(1)}%</small>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="overview-meter" aria-hidden="true">
              {counts.map(({ label, value, tone }) => (
                <i
                  className={tone}
                  key={label}
                  style={{ width: (100 * value) / total + "%" }}
                />
              ))}
            </div>
          </>
        ) : scope === "all" && boards.TSE && boards.OTC ? (
          <p className="overview-muted">兩市資料未同步，請分開查看。</p>
        ) : (
          missing
        )}
        <div className="breadth-source">
          <small>
            {!online ? "離線 · " : ""}
            {breadth?.at
              ? "富果一般股快照" + (stale ? " · 已過期" : " · 延遲依方案")
              : breadth
                ? source
                : ""}
          </small>
          {message ? (
            <small role="status">{message}</small>
          ) : (
            !direct &&
            online && <button onClick={openSettings}>設定盤中快照</button>
          )}
        </div>
      </Tile>
      <div className="overview-pair">
        <Tile
          title="貪婪指數"
          date={
            marketName +
            (breadth
              ? " · " + (stamp || breadth.date.slice(5).replace("-", "/"))
              : "")
          }
        >
          {sentiment !== null ? (
            <>
              <div className="indicator-value">
                <strong key={scope}>
                  <RollingNumber>{String(sentiment)}</RollingNumber>
                </strong>
                <small>/100</small>
                <b
                  className={
                    sentiment >= 60 ? "up" : sentiment <= 40 ? "down" : ""
                  }
                >
                  {sentiment >= 60 ? "貪婪" : sentiment <= 40 ? "恐懼" : "中性"}
                </b>
              </div>
              <Indicator label={marketName + "貪婪指數"} value={sentiment} />
            </>
          ) : (
            missing
          )}
        </Tile>
        <Tile title="台指 VIX" date={vix?.date}>
          {vix ? (
            <>
              <div className="indicator-value">
                <strong>
                  <RollingNumber>{vix.price.toFixed(2)}</RollingNumber>
                </strong>
              </div>
              <Indicator label="台指 VIX" value={vix.price} />
              <History values={vix.history} intraday={!!intraday} />
            </>
          ) : (
            missing
          )}
          {intraday ? (
            <small className="vix-link">內網 · {intraday.time}</small>
          ) : (
            <a
              aria-label="期交所台指 VIX 收盤資料"
              className="vix-link"
              href="https://www.taifex.com.tw/cht/7/vixDaily3MNew"
              target="_blank"
              rel="noopener noreferrer"
            >
              {closingVix?.backup ? "備援收盤" : "期交所"} ↗
            </a>
          )}
        </Tile>
      </div>
      <Tile className="funds-card" title="上市三大法人" date={funds?.date}>
        {funds ? (
          <>
            <p>
              合計買賣超{" "}
              <strong className={color(funds.total)}>
                {billions(funds.total)}
              </strong>
            </p>
            {funds.fiveDay !== null && (
              <p>
                近五日合計{" "}
                <b className={color(funds.fiveDay)}>
                  {billions(funds.fiveDay)}
                </b>
              </p>
            )}
            <dl className="overview-values">
              {(
                [
                  ["外資", funds.foreign],
                  ["投信", funds.trust],
                  ["自營商", funds.dealer],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className={color(value)}>{billions(value)}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          missing
        )}
      </Tile>
      <Margin backup={data?.margin} online={online} retry={retry} />
    </section>
  );
}
