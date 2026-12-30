"use client";

import { useInBrowser } from "@/components/hooks";
import { clockTime, shortTime, sinceTime } from "@/lib/format";

/** "hace 9 min", para usar dentro de una frase. En el servidor es null. */
export function useSince(value: number): string | null {
  return useInBrowser() ? sinceTime(new Date(value)) : null;
}

/** Hora en la zona horaria de quien mira. En el servidor queda vacía para no mostrar otra. */
export function Time({
  value,
  clock,
  className,
}: {
  value: number;
  clock?: boolean;
  className?: string;
}) {
  const inBrowser = useInBrowser();
  const date = new Date(value);
  return (
    <time dateTime={date.toISOString()} className={className}>
      {inBrowser ? (clock ? clockTime(date) : shortTime(date)) : ""}
    </time>
  );
}
