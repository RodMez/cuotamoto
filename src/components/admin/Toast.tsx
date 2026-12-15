"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type Toast = { id: number; kind: "ok" | "err" | "info"; text: string };
const Ctx = createContext<{ push: (kind: Toast["kind"], text: string) => void }>({ push: () => {} });

export const useToast = () => useContext(Ctx);

let seq = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast["kind"], text: string) => {
    const id = seq++;
    setItems((p) => [...p, { id, kind, text }]);
    setTimeout(() => setItems((p) => p.filter((t) => t.id !== id)), 3800);
  }, []);
  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div aria-live="polite" className="app-toasts">
        {items.map((t) => (
          <div
            key={t.id}
            className={`notice ${t.kind === "ok" ? "notice-ok" : t.kind === "err" ? "notice-error" : "notice-warning"}`}
          >
            <p className="leading-snug">{t.text}</p>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
