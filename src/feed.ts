import { feedConfig } from "./db";
export function validateFeed(url: string, enabled: boolean) {
  const parsed = feedConfig.safeParse({
    id: "quotes",
    url: url.trim(),
    enabled,
  });
  if (!parsed.success)
    throw Error("請填完整的 HTTP 或 HTTPS 網址，不含帳密、查詢參數或金鑰。");
  return parsed.data;
}
export function allowedFeed(value: string) {
  try {
    const url = new URL(value);
    return (
      url.origin === location.origin ||
      (url.host === "192.168.1.111:8900" && url.pathname === "/api/quotes") ||
      (url.protocol === "https:" &&
        url.hostname.endsWith(".workers.dev") &&
        !url.port)
    );
  } catch {
    return false;
  }
}
export async function fetchFeed(url: string): Promise<Record<string, unknown>> {
  const valid = validateFeed(url, true);
  if (!allowedFeed(valid.url)) throw Error("請填入已放行的行情網址");
  const response = await fetch(valid.url, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  const data = await response.json();
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Error("行情格式不符");
  return data;
}
