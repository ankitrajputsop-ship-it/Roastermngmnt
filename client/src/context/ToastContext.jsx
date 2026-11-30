import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { cx } from "../lib/format";

const ToastContext = createContext(null);

const TONES = {
  success: { bar: "bg-emerald-500", icon: "✓", ring: "ring-emerald-100" },
  error: { bar: "bg-rose-500", icon: "!", ring: "ring-rose-100" },
  info: { bar: "bg-brand-500", icon: "i", ring: "ring-brand-100" },
  warning: { bar: "bg-amber-500", icon: "!", ring: "ring-amber-100" },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    ({ title, description, tone = "info", duration = 4200 }) => {
      counter.current += 1;
      const id = counter.current;
      setToasts((list) => [...list, { id, title, description, tone }]);
      window.setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  const value = useMemo(
    () => ({
      toast,
      success: (title, description) =>
        toast({ title, description, tone: "success" }),
      error: (title, description) =>
        toast({ title, description, tone: "error", duration: 6000 }),
      info: (title, description) => toast({ title, description, tone: "info" }),
      warning: (title, description) =>
        toast({ title, description, tone: "warning" }),
      dismiss,
    }),
    [toast, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-full max-w-sm flex-col gap-2">
        {toasts.map((t) => {
          const tone = TONES[t.tone] || TONES.info;
          return (
            <div
              key={t.id}
              role="status"
              className={cx(
                "pointer-events-auto flex animate-slide-in items-start gap-3 overflow-hidden rounded-xl border border-slate-200 bg-white p-3 pr-4 shadow-lg ring-4",
                tone.ring,
              )}
            >
              <span
                className={cx(
                  "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white",
                  tone.bar,
                )}
              >
                {tone.icon}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-800">
                  {t.title}
                </p>
                {t.description ? (
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                    {t.description}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="text-slate-400 transition hover:text-slate-600"
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
