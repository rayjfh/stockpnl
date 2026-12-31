self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).pathname !== new URL(self.registration.scope).pathname) return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>盤勢站</title><body style="background:#0c0f13;color:white;text-align:center;padding-top:25vh;font:18px system-ui"><h1>盤勢站</h1><p>無法連線至 NAS，目前無法取得行情。</p><a style="color:#81c9ff" href="./">重新連線</a></body></html>',
    {headers: {'Content-Type':'text/html; charset=utf-8'}}
  )));
});
