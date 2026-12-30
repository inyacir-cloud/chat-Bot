"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button, IconButton, cx } from "@/components/ui";

/**
 * Ventana sobre la página. Se abre al montarse y se cierra al desmontarse.
 * - drawer: panel lateral en computadora, pantalla completa en el teléfono
 * - center: aviso o formulario corto al centro
 */
export function Modal({
  title,
  variant = "drawer",
  onClose,
  children,
  footer,
}: {
  title: string;
  variant?: "drawer" | "center";
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // En el teléfono no: abriría el teclado antes de ver el formulario
    if (window.matchMedia("(pointer: fine)").matches) {
      element?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      data-variant={variant}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className={cx(
        "bg-paper text-ink open:flex open:flex-col",
        variant === "drawer"
          ? "ml-auto h-dvh max-h-none w-full max-w-none sm:max-w-[31rem]"
          : "m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl"
      )}
    >
      <header
        className={cx(
          "flex items-center gap-3 pr-3 pl-5",
          variant === "drawer" ? "border-b border-line py-3" : "pt-4"
        )}
      >
        <h2 id={titleId} className="display flex-1 text-xl">
          {title}
        </h2>
        <IconButton label="Cerrar" onClick={onClose}>
          <X className="size-5" aria-hidden="true" />
        </IconButton>
      </header>
      <div className={cx("min-h-0 flex-1 overflow-y-auto px-5", variant === "drawer" ? "py-6" : "pt-2 pb-5")}>
        {children}
      </div>
      <footer
        className={cx(
          "flex flex-wrap items-center justify-end gap-3 px-5",
          variant === "drawer"
            ? "border-t border-line py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            : "pb-5"
        )}
      >
        {footer}
      </footer>
    </dialog>
  );
}

export function ConfirmDialog({
  title,
  confirmLabel,
  busy,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      title={title}
      variant="center"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus>
            Cancelar
          </Button>
          <Button variant="danger" busy={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-soft">{children}</p>
    </Modal>
  );
}
