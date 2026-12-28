// One credential-free GET for the URL chosen in Settings. No portfolio data.
self.onmessage = async ({ data: endpoint }) => {
  try {
    const url = new URL(endpoint);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      self.postMessage({ error: "請填完整行情網址，勿附帳密或參數。" });
      return;
    }
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) {
      self.postMessage({ error: "HTTP " + response.status });
      return;
    }
    const data = await response.json().catch(() => null);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      self.postMessage({ error: "已連線，但回應不是行情 JSON 物件。" });
      return;
    }
    self.postMessage({ data });
  } catch {
    self.postMessage({ error: "network" });
  }
};
