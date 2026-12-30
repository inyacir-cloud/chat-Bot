"use client";

import { useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { LoaderCircle, X } from "lucide-react";
import { buttonClass, cx, type ButtonLook } from "@/components/styles";

export { buttonClass, cx };

/* ------------------------------ Botones ------------------------------ */

export function Button({
  variant,
  size,
  busy,
  className,
  children,
  disabled,
  ...rest
}: ButtonLook & { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(buttonClass({ variant, size }), className)}
    >
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: { label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        "grid size-11 shrink-0 place-items-center rounded-lg text-soft transition-colors hover:bg-canvas hover:text-ink lg:size-9",
        className
      )}
    >
      {children}
    </button>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  onDark,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  onDark?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={() => onChange(!checked)}
      className={cx(
        // el ::before agranda la zona que se puede tocar
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors before:absolute before:-inset-x-1 before:-inset-y-2.5",
        onDark ? (checked ? "bg-live" : "bg-white/35") : checked ? "bg-leaf" : "bg-edge",
        className
      )}
    >
      <span
        className={cx(
          "size-[1.125rem] rounded-full transition-transform",
          onDark && checked ? "bg-pine" : "bg-white",
          checked ? "translate-x-[1.4375rem]" : "translate-x-[0.1875rem]"
        )}
      />
    </button>
  );
}

/* ------------------------------- Campos ------------------------------- */

export const inputClass =
  "w-full rounded-lg border border-edge bg-paper px-3 text-base text-ink placeholder:text-soft focus:border-leaf focus:outline-2 focus:-outline-offset-1 focus:outline-leaf aria-invalid:border-brick";

export type FieldProps = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
};

export function Field({
  label,
  hint,
  error,
  optional,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  optional?: boolean;
  children: (props: FieldProps) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div>
      <label htmlFor={id} className="font-semibold">
        {label}
        {optional && <span className="ml-1.5 font-normal text-soft">(opcional)</span>}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-0.5 text-[0.9375rem] text-soft">
          {hint}
        </p>
      )}
      <div className="mt-2">
        {children({
          id,
          "aria-describedby": describedBy || undefined,
          "aria-invalid": error ? true : undefined,
        })}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[0.9375rem] font-medium text-brick">
          {error}
        </p>
      )}
    </div>
  );
}

/** Lista de palabras: se agregan con Enter o coma y se quitan con la x. */
export function WordsInput({
  words,
  onChange,
  placeholder,
  ...field
}: {
  words: string[];
  onChange: (words: string[]) => void;
  placeholder?: string;
} & FieldProps) {
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const add = (raw: string) => {
    const fresh = raw
      .split(/[,\n]/)
      .map((word) => word.trim().toLowerCase())
      .filter((word) => word && !words.includes(word));
    if (fresh.length > 0) onChange([...words, ...Array.from(new Set(fresh))]);
    setDraft("");
  };

  return (
    <div
      onClick={() => input.current?.focus()}
      className={cx(
        "flex cursor-text flex-wrap items-center gap-1.5 rounded-lg border bg-paper p-1.5 focus-within:border-leaf focus-within:outline-2 focus-within:-outline-offset-1 focus-within:outline-leaf",
        field["aria-invalid"] ? "border-brick" : "border-edge"
      )}
    >
      {words.map((word) => (
        <span key={word} className="flex h-8 items-center rounded-md bg-canvas pl-2.5">
          {word}
          <button
            type="button"
            aria-label={`Quitar “${word}”`}
            onClick={(event) => {
              event.stopPropagation();
              onChange(words.filter((other) => other !== word));
            }}
            className="grid size-8 place-items-center rounded-md text-soft hover:text-brick"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        {...field}
        ref={input}
        value={draft}
        placeholder={words.length === 0 ? placeholder : "Agregar otra"}
        autoComplete="off"
        onChange={(event) =>
          event.target.value.includes(",") ? add(event.target.value) : setDraft(event.target.value)
        }
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add(draft);
          } else if (event.key === "Backspace" && draft === "" && words.length > 0) {
            onChange(words.slice(0, -1));
          }
        }}
        onBlur={() => draft.trim() && add(draft)}
        className="h-8 min-w-32 flex-1 bg-transparent px-1.5 text-base outline-none placeholder:text-soft"
      />
    </div>
  );
}

/* ------------------------------ Mensajes ------------------------------ */

export function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 rounded-full bg-sun px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-ink">
      {children}
    </span>
  );
}

export function EmptyState({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-edge px-6 py-12 text-center">
      <h2 className="display text-xl">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-soft">{children}</p>
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-3">{actions}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  children,
  action,
  back,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-3 lg:min-h-10">
        <div className="flex flex-wrap items-center gap-x-1">
          {back}
          <h1 className="display text-[1.75rem]">{title}</h1>
        </div>
        {action}
      </div>
      {children && <p className="mt-2 max-w-xl text-soft">{children}</p>}
    </header>
  );
}
