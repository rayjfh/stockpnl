import { useState, useEffect } from "react";
import { z } from "zod";
import { request } from "./market";

const url =
  "https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?response=json&selectType=MS";
const key = "twse-margin";
const reportSchema = z.object({
  stat: z.literal("OK"),
  date: z.string().regex(/^\d{8}$/),
  tables: z.array(
    z.object({
      fields: z.array(z.string()).default([]),
      data: z.array(z.array(z.string())).default([]),
    }),
  ),
});
function parse(raw: unknown) {
  const result = reportSchema.safeParse(raw);
  if (!result.success) return;
  const { date, tables } = result.data;
  const day = date.replace(/(....)(..)(..)/, "$1-$2-$3");
  const timestamp = Date.parse(day);
  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== day ||
    timestamp > Date.now() + 28800000
  )
    return;
  const table = tables.find((t) => t.fields.includes("今日餘額"));
  if (!table) return;
  function balance(label: string) {
    const row = table?.data.find((r) => r[0] === label);
    function value(column: string) {
      const text = row?.[table!.fields.indexOf(column)]?.trim();
      return text && /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)
        ? Number(text.replaceAll(",", ""))
        : NaN;
    }
    const current = value("今日餘額"),
      previous = value("前日餘額");
    if (Number.isSafeInteger(current) && Number.isSafeInteger(previous))
      return { current, previous, change: current - previous };
  }
  const money = balance("融資金額(仟元)"),
    short = balance("融券(交易單位)"),
    long = balance("融資(交易單位)");
  if (money && short && long) return { day, money, short, long };
}
function cached() {
  try {
    return parse(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return undefined;
  }
}
export function Margin({
  backup,
  online,
  retry,
}: {
  backup: unknown;
  online: boolean;
  retry: number;
}) {
  const [last, setLast] = useState(cached);
  const [status, setStatus] = useState("查詢中…");
  const snapshot = parse(backup);
  const data = snapshot && (!last || snapshot.day > last.day) ? snapshot : last;
  useEffect(() => {
    if (!online) return;
    let active = true,
      running = false;
    async function update() {
      if (document.hidden || running) return;
      running = true;
      setStatus("查詢中…");
      try {
        const raw = await request(url, undefined, 10000);
        const next = parse(raw);
        if (!active) return;
        if (
          !next ||
          next.day < (cached()?.day ?? "") ||
          next.day < (snapshot?.day ?? "")
        )
          throw Error();
        setLast(next);
        try {
          localStorage.setItem(key, JSON.stringify(raw));
        } catch {
          /* keep the in-memory report */
        }
        setStatus(
          "台北時間 " +
            new Date().toLocaleTimeString("zh-TW", {
              timeZone: "Asia/Taipei",
              hourCycle: "h23",
            }) +
            " 查詢",
        );
      } catch {
        if (active) setStatus("查詢失敗");
      } finally {
        running = false;
      }
    }
    void update();
    const timer = setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [online, retry, snapshot?.day]);
  return (
    <section className="card panel overview-tile margin-report">
      <div className="overview-tile-heading">
        <h3>上市融資融券</h3>
        <small>{data?.day}</small>
      </div>
      {data ? (
        <table>
          <thead>
            <tr>
              <th>項目</th>
              <th>餘額</th>
              <th>較前日</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["融資金額", data.money, 100000, "億"],
                ["融資張數", data.long, 1, "張"],
                ["融券張數", data.short, 1, "張"],
              ] as const
            ).map(([label, row, scale, unit]) => {
              const format = (value: number, signed = false) =>
                (value !== 0 && Math.abs(value / scale) < 0.005
                  ? (value < 0 ? "−" : "+") + "<0.01"
                  : (value / scale).toLocaleString("zh-TW", {
                      minimumFractionDigits: scale === 1 ? 0 : 2,
                      maximumFractionDigits: 2,
                      signDisplay: signed ? "exceptZero" : "auto",
                    })) + unit;
              return (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{format(row.current)}</td>
                  <td
                    className={
                      row.change > 0 ? "up" : row.change < 0 ? "down" : ""
                    }
                  >
                    {format(row.change, true)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p>{online && status === "查詢中…" ? status : "暫無有效報表"}</p>
      )}
      <small>
        <a
          href="https://www.twse.com.tw/zh/trading/margin/mi-margn.html"
          target="_blank"
          rel="noopener noreferrer"
        >
          證交所 ↗
        </a>{" "}
        · 晚間公布，次日可能調整
        <br />
        {online ? status : "離線"}
        {data && (!online || status === "查詢失敗") ? " · 顯示已儲存報表" : ""}
      </small>
    </section>
  );
}
