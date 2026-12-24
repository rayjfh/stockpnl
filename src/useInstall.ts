import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt(): Promise<unknown> };

export function useInstall() {
  const [pending, setPending] = useState<InstallEvent>();
  const [installed, setInstalled] = useState(
    () =>
      matchMedia("(display-mode: standalone)").matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone,
  );
  useEffect(() => {
    function ready(event: Event) {
      event.preventDefault();
      setPending(event as InstallEvent);
    }
    function done() {
      setPending(undefined);
      setInstalled(true);
    }
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  return {
    installed,
    prompt:
      pending &&
      (async () => {
        setPending(undefined);
        try {
          await pending.prompt();
        } catch {
          // The browser may invalidate a saved prompt. Keep manual steps available.
        }
      }),
  };
}
