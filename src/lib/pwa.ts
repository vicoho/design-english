import { toast } from "../ui/Toast";

let regRef: ServiceWorkerRegistration | null = null;
let initialized = false;

/** Register the Service Worker, silently check for updates on resume, and notify once when a new build activates. */
export function initPwaUpdates() {
  if (initialized || !import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  initialized = true;

  const hadController = Boolean(navigator.serviceWorker.controller);
  let prompted = false;

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || prompted) return;
    prompted = true;
    toast(
      "已获取新版本，点击刷新生效",
      "ok",
      { label: "立即刷新", onClick: () => window.location.reload() },
      12000,
    );
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((reg) => {
        regRef = reg;
        void reg.update().catch(() => null);
      })
      .catch(() => null);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && regRef) {
      void regRef.update().catch(() => null);
    }
  });
}

/** Check for a newer Service Worker (bounded so offline never hangs), then reload the page. */
export async function refreshApp() {
  if ("serviceWorker" in navigator) {
    try {
      const reg = regRef ?? (await navigator.serviceWorker.getRegistration());
      if (reg) {
        await Promise.race([
          reg.update().catch(() => null),
          new Promise((resolve) => window.setTimeout(resolve, 1500)),
        ]);
      }
    } catch {
      // Offline or unavailable: fall through to reload cached shell.
    }
  }
  window.location.reload();
}
