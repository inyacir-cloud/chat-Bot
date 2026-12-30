"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";

type Options = { error?: boolean; action?: { label: string; run: () => void } };
type Notify = (text: string, options?: Options) => void;
type Toast = Options & { id: number; text: string };

const ToastContext = createContext<Notify>(() => {});

/** Avisos cortos: "Se guardó", "Se eliminó" con opción de deshacer, o un error. */
export function useToast(): Notify {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const lastId = useRef(0);

  const close = useCallback((id: number) => {
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback<Notify>(
    (text, options = {}) => {
      const id = ++lastId.current;
      setToasts((list) => [...list.slice(-2), { ...options, id, text }]);
      setTimeout(() => close(id), options.action || options.error ? 8000 : 4000);
    },
    [close]
  );

  return (
    <ToastContext value={notify}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto flex max-w-md animate-[pop-in_.2s_ease-out] items-center gap-3 rounded-xl bg-ink py-2 pr-2 pl-4 text-white shadow-lg"
          >
            {toast.error && <CircleAlert className="size-5 shrink-0 text-sun" aria-hidden="true" />}
            <span className="py-1.5 pr-2">{toast.text}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.run();
                  close(toast.id);
                }}
                className="h-10 shrink-0 rounded-lg px-3 font-semibold text-live hover:bg-white/10"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext>
  );
}
