import { useSyncExternalStore } from "react";

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface T {
  id: number;
  text: string;
  tone: "info" | "ok" | "warn";
  action?: ToastAction;
}

let items: T[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function dismiss(id: number) {
  items = items.filter((x) => x.id !== id);
  emit();
}

export function toast(
  text: string,
  tone: T["tone"] = "info",
  action?: ToastAction,
  durationMs?: number,
) {
  const id = Date.now() + Math.random();
  items = [...items.slice(-2), { id, text, tone, action }];
  emit();
  const ms = durationMs ?? (action ? 4500 : 3200);
  window.setTimeout(() => dismiss(id), ms);
}

export function Toasts() {
  const list = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => items,
  );
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          <span className="toast-text">{t.text}</span>
          {t.action && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                t.action?.onClick();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
