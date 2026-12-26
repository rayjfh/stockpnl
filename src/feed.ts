const key = "market-session-v1";
function session() {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null") as {
      url: string;
      token: string;
    } | null;
  } catch {
    return null;
  }
}
export const connected = () => !!session();
export async function feed(path: string, config = session()) {
  if (
    !config ||
    !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i.test(config.url)
  )
    throw Error("請使用固定 Workers 網址");
  const r = await fetch(config.url + "/api/" + path, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(9000),
    headers: { Authorization: "Bearer " + config.token },
  });
  if (!r.ok) throw Error("行情服務 " + r.status);
  return r.json();
}
export async function pair(url: string, token: string) {
  const config = { url: new URL(url).origin, token };
  const response = await feed("health", config);
  if (response?.service !== "market-data-v1") throw Error("服務不符");
  sessionStorage.setItem(key, JSON.stringify(config));
}
export function unpair() {
  sessionStorage.removeItem(key);
}
