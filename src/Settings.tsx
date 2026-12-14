import { disconnect, configured } from "./fugle";
import { useEffect, useState } from "react";
import { db, dump, restore, reset } from "./db";
import { endpoint } from "./market";
import { useLiveQuery } from "dexie-react-hooks";
function download(name: string, data: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([data], { type: "application/octet-stream" }),
  );
  a.download = "StockPnL." + name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function csv() {
  const rows = [
    ...(await db.holdings.toArray()),
    ...(await db.transactions.toArray()),
  ];
  const cell = (s: string) =>
    '"' + (/^[\s]*[=@+\-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
  const keys = Object.keys(rows[0] || {});
  download(
    "csv",
    "\ufeff" +
      keys.join(",") +
      "\n" +
      rows
        .map((e) => keys.map((k) => cell(e[k as keyof typeof e])).join(","))
        .join("\r\n"),
  );
}
export function Settings({
  seconds,
  change,
}: {
  seconds: string;
  change: (s: string) => void;
}) {
  const [info, set] = useState("讀取中");
  const pics = useLiveQuery(() => db.screenshots.toArray()) || [];
  const imports = useLiveQuery(() => db.importHistory.toArray()) || [];
  useEffect(() => {
    Promise.all([navigator.storage.estimate(), navigator.storage.persisted()])
      .then(([e, p]) =>
        set(
          ((e.usage || 0) / 1048576).toFixed(1) +
            " MB / " +
            Math.round((e.quota || 0) / 1048576) +
            " MB · " +
            (p ? "已持久化" : "尚未持久化"),
        ),
      )
      .catch(() => set("瀏覽器未提供"));
  }, []);
  return (
    <>
      <h2>設定與資料管理</h2>
      <label>
        行情更新頻率
        <select value={seconds} onChange={(e) => change(e.target.value)}>
          {[15, 30, 60, 300, 0].map((n) => (
            <option key={n} value={n}>
              {n ? n + " 秒" : "僅手動"}
            </option>
          ))}
        </select>
      </label>
      <p>
        {configured()
          ? "台股使用富果直連，每檔每次更新使用一次配額。"
          : endpoint
            ? "已設定行情代理，只傳股票代號。"
            : "台股使用全市場盤後檔，美股請手動輸入現價或設定代理。"}{" "}
        更新頻率不代表行情即時性。時段依交易所平日時間估算，未扣假日。手動價與盤後價皆非即時。
      </p>
      <h3>裝置儲存空間</h3>
      <p>{info}</p>
      <p>
        本機資料與備份未加密，不會跨裝置同步。清除網站資料可能遺失紀錄，請定期備份，並妥善保管檔案。
      </p>
      <div className="flex gap-2 flex-wrap">
        <button
          className="primary"
          onClick={async () =>
            download("backup.json", JSON.stringify(await dump()))
          }
        >
          JSON 備份
        </button>
        <button className="outline" onClick={csv}>
          匯出 CSV
        </button>
      </div>
      <label>
        從 JSON 還原
        <input
          type="file"
          accept=".json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const data = JSON.parse(await f.text());
              if (confirm("將覆蓋目前所有組合，確定還原？")) {
                await restore(data);
                location.reload();
              }
            } catch {
              alert("備份格式或內容錯誤，未還原");
            }
          }}
        />
      </label>
      <details>
        <summary>
          匯入紀錄 ({imports.length}) · 原圖 ({pics.length})
        </summary>
        {imports.map((i) => (
          <p key={i.id}>
            {new Date(i.at).toLocaleString()} · {i.count} 筆
          </p>
        ))}
        {pics.map((i) => (
          <div key={i.id}>
            <img src={i.data} />
            <button onClick={() => db.screenshots.delete(i.id)}>
              刪除圖片
            </button>
          </div>
        ))}
      </details>
      <p>
        在 iPhone 使用 Safari 分享選單的「加入主畫面」，或在 Chrome
        選擇安裝應用程式。
      </p>
      <button
        className="up"
        onClick={async () => {
          if (
            confirm("確定清除所有投資組合、交易和截圖？") &&
            confirm("此操作無法復原，確認永久刪除？")
          ) {
            await disconnect();
            await reset();
            localStorage.removeItem("portfolio");
            location.reload();
          }
        }}
      >
        清除全部資料
      </button>
    </>
  );
}
