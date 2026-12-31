type Listener = (data: Record<string, unknown>) => void;
const listeners = new Set<Listener>();
let stream: EventSource | undefined;

function sync() {
  if (document.hidden || !listeners.size) {
    stream?.close();
    stream = undefined;
    return;
  }
  if (stream || !window.EventSource) return;
  const current = new EventSource("/api/stream");
  stream = current;
  current.onmessage = (event) => {
    if (current !== stream) return;
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    for (const listener of listeners) listener(data);
  };
}
export function subscribe(listener: Listener) {
  listeners.add(listener);
  document.addEventListener("visibilitychange", sync);
  sync();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) document.removeEventListener("visibilitychange", sync);
    sync();
  };
}
