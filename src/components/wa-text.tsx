import type { ReactNode } from "react";
import { cx } from "@/components/styles";

// *negritas*, _cursivas_, ~tachado~ y enlaces, igual que los interpreta WhatsApp
const TOKENS =
  /(?<!\w)(?:\*(?=\S)[^*\n]*?\S\*|_(?=\S)[^_\n]*?\S_|~(?=\S)[^~\n]*?\S~)(?!\w)|https?:\/\/\S+/g;

function render(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKENS)) {
    const token = match[0];
    if (match.index > last) parts.push(text.slice(last, match.index));
    const inner = token.slice(1, -1);
    if (token.startsWith("*")) parts.push(<strong key={match.index}>{render(inner)}</strong>);
    else if (token.startsWith("_")) parts.push(<em key={match.index}>{render(inner)}</em>);
    else if (token.startsWith("~")) parts.push(<s key={match.index}>{render(inner)}</s>);
    else
      parts.push(
        <span key={match.index} className="text-[#027eb5]">
          {token}
        </span>
      );
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Texto con el formato de WhatsApp. */
export function WaText({ text, className }: { text: string; className?: string }) {
  return <span className={cx("whitespace-pre-wrap", className)}>{render(text)}</span>;
}

/** El mismo texto en una línea y sin marcas, para vistas previas. */
export function plainText(text: string): string {
  return text.replace(/[*_~]/g, "").replace(/\s+/g, " ").trim();
}

export function Bubble({
  side,
  className,
  children,
}: {
  side: "left" | "right";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div data-side={side} className={cx("bubble", className)}>
      {children}
    </div>
  );
}
