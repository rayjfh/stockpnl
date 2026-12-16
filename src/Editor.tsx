import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { isTaiwan, blank, type Entry, type Quote, entry } from "./model";
import { encode } from "./ocr";
import { save } from "./db";
export type Form = {
  rows: Entry[];
  prices?: Record<string, string>;
  files?: File[];
  texts?: string[];
  uncertain?: string[];
  editing?: boolean;
};
export function Editor({
  form,
  close,
}: {
  form: Form;
  close: (symbol: string) => void;
}) {
  const [rows, set] = useState(form.rows),
    [keep, retain] = useState(false),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [prices, price] = useState<Record<string, string>>(form.prices || {});
  async function submit() {
    wait(true);
    try {
      const quotes: Quote[] = [];
      for (const e of rows) {
        if (!isTaiwan(e.s))
          throw Error("僅支援台股，請輸入數字開頭的股票或 ETF 代號。");
        if (!entry.safeParse(e).success)
          throw Error(
            "請確認代號、股數、價格與日期。台股股數須為整數，費稅請填非負數。",
          );
        const shot = form.prices?.[e.id] === prices[e.id];
        if (prices[e.id])
          quotes.push({
            s: e.s,
            price: prices[e.id],
            prev: prices[e.id + "p"] || undefined,
            at: shot ? new Date(0).toISOString() : new Date().toISOString(),
            source: shot ? "庫存截圖" : "手動輸入",
            state: "未確認",
            delay: shot ? "截圖時間未知" : "手動",
          });
      }
      if (
        new Set(rows.filter((x) => x.side === "持股").map((x) => x.s)).size !==
        rows.filter((x) => x.side === "持股").length
      )
        throw Error("同一股票請保留一筆快照");
      await save(
        rows,
        form.files
          ? keep
            ? await Promise.all(form.files.map(encode))
            : []
          : undefined,
        quotes,
      );
      close(rows[0].s);
    } catch (e) {
      fail(e instanceof Error ? e.message : "儲存失敗");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h2>
        {form.files ? "確認辨識結果" : form.editing ? "編輯紀錄" : "新增紀錄"}
      </h2>
      {form.texts && (
        <>
          <p className="warn">
            黃色為缺漏或待核對欄位。方向不明時先列為持股，請對照原圖確認。
          </p>
          {form.texts
            .filter((t) => t.startsWith("名稱修正，請核對："))
            .map((t, i) => (
              <p className="warn" key={i}>
                {t}
              </p>
            ))}
          <details>
            <summary>辨識原文與整張信心值</summary>
            <pre>{form.texts.join("\n")}</pre>
          </details>
        </>
      )}
      {rows.map((e, index) => {
        function update(k: keyof Entry, v: string) {
          set(rows.map((x) => (x.id === e.id ? { ...e, [k]: v } : x)));
        }
        function field(k: keyof Entry, label: string, type = "text") {
          return (
            <label
              className={
                form.files &&
                (!e[k] ||
                  ["qty", "cost", "s", "side"].includes(k) ||
                  form.texts?.some((x) => parseInt(x) < 85) ||
                  form.uncertain?.some((word) => e[k].includes(word)))
                  ? "verify"
                  : ""
              }
            >
              {label}
              <input
                type={type}
                step={type === "time" ? 1 : undefined}
                value={e[k]}
                onChange={(x) =>
                  update(
                    k,
                    k === "s"
                      ? x.target.value.trim().toUpperCase()
                      : x.target.value,
                  )
                }
              />
            </label>
          );
        }
        return (
          <section className="fields" key={e.id}>
            {rows.length > 1 && (
              <strong className="entry-title">
                第 {index + 1} / {rows.length} 筆　{e.name || e.s}
              </strong>
            )}
            <label className={form.files ? "verify" : ""}>
              類型
              <select
                value={e.side}
                disabled={form.editing}
                onChange={(x) => update("side", x.target.value)}
              >
                {["持股", "買入", "賣出"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            {field("s", "股票代號 *")}
            {field("name", "股票名稱")}
            {field("qty", "股數 *")}
            {field("cost", e.side === "持股" ? "平均成本 *" : "成交價格 *")}
            {field(
              "date",
              e.side === "持股" ? "快照日期" : "成交日期 *",
              "date",
            )}
            {field("time", "時間", "time")}
            {field("fee", "手續費")}
            {field("tax", "交易稅")}
            {field("broker", "券商未實現損益")}
            {field("note", "除權息／分割修正備註")}
            {["", "p"].map((key) => (
              <label key={key}>
                {key
                  ? "昨收"
                  : form.prices?.[e.id]
                    ? "截圖市價（非即時）"
                    : "手動現價"}
                <input
                  value={prices[e.id + key] || ""}
                  onChange={(x) =>
                    price({ ...prices, [e.id + key]: x.target.value })
                  }
                />
              </label>
            ))}
            {rows.length > 1 && (
              <button onClick={() => set(rows.filter((x) => x !== e))}>
                <Trash2 size={16} />
                移除
              </button>
            )}
          </section>
        );
      })}
      <p>
        同代號持股會覆蓋舊快照。未填日期視為期初，填日期未填時間視為當日收盤。僅計入快照後交易。手動現價會在取得後續行情時更新。
      </p>
      {form.files && (
        <label>
          <input
            type="checkbox"
            checked={keep}
            onChange={(x) => retain(x.target.checked)}
          />{" "}
          在本機保留原圖
        </label>
      )}
      <div className="editor-actions">
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          {!form.editing && (
            <button onClick={() => set([...rows, blank(rows[0].p)])}>
              <Plus size={16} />
              再加一筆
            </button>
          )}
          <button className="primary" disabled={busy} onClick={submit}>
            確認儲存
          </button>
        </div>
      </div>
    </>
  );
}
