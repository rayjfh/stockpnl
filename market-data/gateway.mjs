// Deploy as a separate Worker. Set API_ORIGIN to the fixed HTTPS tunnel origin.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (
      !["GET", "OPTIONS"].includes(request.method) ||
      !/^\/api\/(health|quotes|indices|sparks|overview|vix|breadth|margin|institutional|sentiment)$/.test(
        url.pathname,
      )
    )
      return new Response(null, { status: 404 });
    const target = new URL(env.API_ORIGIN);
    if (target.protocol !== "https:")
      return new Response(null, { status: 503 });
    target.pathname = url.pathname;
    target.search = url.search;
    const headers = new Headers();
    for (const key of [
      "Origin",
      "Authorization",
      "Access-Control-Request-Method",
      "Access-Control-Request-Headers",
    ]) {
      const val = request.headers.get(key);
      if (val) headers.set(key, val);
    }
    return fetch(target, {
      method: request.method,
      redirect: "error",
      headers,
    });
  },
};
