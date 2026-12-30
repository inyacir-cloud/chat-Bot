"use client";

import { Search } from "lucide-react";
import { cx } from "@/components/ui";

export function SearchBox({
  value,
  onChange,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <label className={cx("relative block", className)}>
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute top-3 left-3.5 size-5 text-soft" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        className="h-11 w-full rounded-full border border-line bg-paper pr-4 pl-11 text-base placeholder:text-soft focus:border-leaf focus:outline-2 focus:-outline-offset-1 focus:outline-leaf"
      />
    </label>
  );
}
