import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db";
import { fetchFeed, validateFeed, allowedFeed } from "./feed";
import { localFuture, stockRows, supplement } from "../scripts/feed";

export function FeedSettings() {
  const saved = useLiveQuery(
    async () => (await db.feeds.get("quotes")) ?? null,
  );
  const [url, edit] = useState<string>(),
    [enabled, toggle] = useState<boolean>(),
    [busy, setBusy] = useState(false),
    [message, show] = useState("");
  const value = url ?? saved?.url ?? "http://192.168.1.111:8900/api/quotes";
  const on = enabled ?? saved?.enabled ?? false;
  async function apply(test: boolean) {
    setBusy(true);
    show("");
    try {
      if (!test && !value.trim() && !on) {
        await db.feeds.delete("quotes");
        show("已清除內網行情網址");
        return;
      }
      const config = validateFeed(value, on);
      if (!test) {
        await db.feeds.put(config);
        show(on ? "已啟用內網行情" : "已儲存，內網行情已停用");
        return;
      }
      const data = await fetchFeed(config.url);
      const tx = localFuture(data.TXF);
      show(
        tx
          ? "連線成功 · 台指期 " + tx.price.toLocaleString("zh-TW")
          : data.TXF
            ? "已連線，台指期報價過期或欄位不完整"
            : stockRows(data).length || Object.keys(supplement({}, data)).length
              ? "連線成功，未提供台指期"
              : "未取得有效行情，請確認網址與格式",
      );
    } catch (e) {
      show(
        e instanceof Error && /^(請填|HTTP |行情格式)/.test(e.message)
          ? e.message
          : test
            ? "連線失敗，請檢查 VPN、HTTPS 憑證與 CORS。"
            : "無法儲存設定",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="feed-settings">
      <h3>內網行情 · VPN / Docker</h3>
      <label>
        <input
          type="checkbox"
          disabled={busy || saved === undefined}
          checked={on}
          onChange={(e) => {
            toggle(e.target.checked);
            show("");
          }}
        />{" "}
        啟用內網行情
      </label>
      <label>
        行情 API 網址
        <input
          type="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="http://192.168.1.111:8900/api/quotes"
          disabled={busy || saved === undefined}
          value={value}
          onChange={(e) => {
            edit(e.target.value);
            show("");
          }}
        />
      </label>
      <p>台指期優先，個股、加權及費半備援。備份會保留網址與開關。</p>
      {value.trim() && !allowedFeed(value) && (
        <p role="alert">
          這個網址不在本站連線允許清單。可先儲存，放行後才能連線。
        </p>
      )}
      {value.trim().startsWith("http://") && location.protocol === "https:" && (
        <p role="alert">
          手機可能封鎖 HTTP。建議使用受信任的 HTTPS 憑證，並允許本站跨域讀取。
        </p>
      )}
      <div className="flex gap-2 flex-wrap">
        <button
          className="outline"
          disabled={busy || !value.trim()}
          onClick={() => apply(true)}
        >
          測試連線
        </button>
        <button
          className="primary"
          disabled={busy || saved === undefined}
          onClick={() => apply(false)}
        >
          儲存行情設定
        </button>
      </div>
      <p role="status">{busy ? "處理中…" : message}</p>
    </section>
  );
}
