// Clases compartidas. Sin "use client" para poder usarlas también en páginas del servidor.

export function cx(...names: (string | false | null | undefined)[]) {
  return names.filter(Boolean).join(" ");
}

const VARIANTS = {
  primary: "bg-leaf text-white hover:bg-leaf-dark",
  secondary: "border border-line bg-paper text-ink hover:border-edge",
  quiet: "text-leaf hover:bg-leaf/10",
  danger: "bg-brick text-white hover:bg-brick/90",
};

const SIZES = {
  md: "h-11 px-4 lg:h-10",
  sm: "h-10 px-3 text-[0.9375rem] lg:h-9",
};

export type ButtonLook = { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES };

export function buttonClass({ variant = "primary", size = "md" }: ButtonLook = {}) {
  return cx(
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-55",
    VARIANTS[variant],
    SIZES[size]
  );
}
