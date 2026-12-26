import { useRef, useState } from "react";
import { authorize, disconnect, configured, QuoteError, saved } from "./fugle";
export function KeyPanel({ changed }: { changed: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false),
    [info, setInfo] = useState(""),
    [keep, setKeep] = useState(false);
  async function start() {
    setBusy(true);
    setInfo("");
    try {
      if (configured()) {
        await disconnect();
        setInfo("已清除金鑰，保留最近報價。");
      } else {
        const input = field.current!,
          token = input.value;
        input.value = "";
        await authorize(token, keep);
        setInfo("驗證成功。示範持股不查價。");
      }
      changed();
    } catch (e) {
      setInfo(
        e instanceof QuoteError
          ? e.message
          : configured()
            ? "無法清除金鑰，請重新嘗試。"
            : "無法連線富果，請確認網路後再試。",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h3>台股盤中報價 · 富果直連</h3>
      <p>
        漲跌家數的盤中快照需富果開發者以上方案，每次更新查詢上市、上櫃各一次。
      </p>
      {configured() ? (
        <p>
          {saved
            ? "此裝置已記住金鑰，開啟時自動連線。"
            : "僅本分頁使用，重整後清除。"}
        </p>
      ) : (
        <>
          <p>以 2330 驗證，只傳代號與金鑰給富果。未勾選時重整即清除。</p>
          <label>
            富果 API Key
            <input
              ref={field}
              type="password"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              disabled={busy}
            />
          </label>
          <label className="mt-3">
            <input
              type="checkbox"
              checked={keep}
              disabled={busy}
              onChange={(e) => setKeep(e.target.checked)}
            />{" "}
            在此裝置記住金鑰
          </label>
          <p>
            金鑰加密存於此瀏覽器，不含在備份內。相同網站來源的程式仍可解密，請只在私人裝置使用。
          </p>
        </>
      )}
      <button className="primary" disabled={busy} onClick={start}>
        {busy
          ? "處理中…"
          : configured()
            ? "中斷富果並清除金鑰"
            : "驗證並連接富果"}
      </button>
      {info && <p role="status">{info}</p>}
    </section>
  );
}
