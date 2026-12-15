"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const modal = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    heading.current?.focus();

    return () => {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return (
    <dialog
      className="modal" ref={modal} aria-modal="true" aria-labelledby={titleId}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className="modal-panel scroll-thin" data-wide={wide || undefined}>
        <div className="modal-header">
          <h2 className="text-lg" id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
          <button className="btn-icon" type="button" onClick={onClose} aria-label="Cerrar">
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="space-y-3">{children}</div>
      </div>
    </dialog>
  );
}

export function Confirm({ title, text, confirmLabel, onCancel, onConfirm, busy, error }: {
  title: string; text: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void; busy?: boolean; error?: string;
}) {
  return (
    <Modal title={title} onClose={() => { if (!busy) onCancel(); }}>
      <p className="text-muted">{text}</p>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <div className="flex gap-2 pt-1">
        <button className="btn btn-danger flex-1" disabled={busy} onClick={onConfirm}>
          {busy ? "Procesando…" : confirmLabel}
        </button>
        <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </Modal>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line bg-canvas px-4 py-8 text-center">
      <p className="font-bold">{title}</p>
      {hint && <p className="max-w-sm text-sm text-muted">{hint}</p>}
      {action}
    </div>
  );
}

export function SkeletonRows({ n = 4 }: { n?: number }) {
  return (
    <div className="space-y-2 p-2" aria-hidden>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="skeleton h-10 w-full" />
      ))}
    </div>
  );
}

export function LoadingPanel({ label }: { label: string }) {
  return (
    <div className="card card-pad" role="status">
      <p className="font-semibold text-muted">{label}</p>
      <SkeletonRows n={3} />
    </div>
  );
}

export function ErrorCarga({ error, reintentar }: { error: string; reintentar: () => void }) {
  return (
    <div className="card card-pad space-y-3">
      <p className="notice notice-error" role="alert">{error}</p>
      <button className="btn btn-ghost" onClick={reintentar}>Reintentar</button>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="block text-sm text-muted">{hint}</span>}
    </label>
  );
}
