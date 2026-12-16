import { db } from "./db";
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
export function Indices() {
  const levels = useLiveQuery(() => db.indexLevels.toArray());
  const [items, set] = useState(read),
    [quotes, load] = useState<Record<string, Item>>({}),
    [edit, choose] = useState(-1),
    [loading, wait] = useState(true);
  useEffect(() => {
    fetch(import.meta.env.BASE_URL + "indices.json")
      .then((r) => r.json())
      .then(load)
      .catch(() => load({}))
      .finally(() => wait(false));
  }, []);
  const choices = {
    ...Object.fromEntries(Object.entries(quotes).map(([k, v]) => [k, v.name])),
    ...defaults,
  };
  function save(next: typeof items) {
    localStorage.setItem("indexDisplay", JSON.stringify(next));
    set(next);
    choose(-1);
  }
  return (
    <section>
      <div className="status">
        盤後日資料 · 非即時　台指期採近月一般盤，費半採美國交易日。
      </div>
      <div className="index-grid">
        {items.map(({ id, label }, i) => {
          const level = levels?.find((v) => v.id === id);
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
            : quotes[id];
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
                    </>
                  ) : (
                    <p>{loading ? "讀取中…" : "暫無資料 · " + id}</p>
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
