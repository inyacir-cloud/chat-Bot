import { cx } from "@/components/styles";

export type Mood = "awake" | "asleep" | "busy";

/** El bot: un globo de chat con ojos. Usa `text-*` para el globo y `[--eyes:...]` para los ojos. */
export function BotFace({ mood, className }: { mood: Mood; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" data-mood={mood} className={cx("shrink-0", className)} aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3h8a9.5 9.5 0 0 1 9.5 9.500v3A9.5 9.5 0 0 1 20 25h-4.800l-6.600 4.600c-.7.4-1.500 0-1.500-.8v-5A9.500 9.500 0 0 1 2.500 15.500v-3A9.500 9.500 0 0 1 12 3Z"
      />
      <g className="bot-eyes" fill="var(--eyes, #0e3a2c)">
        <rect x="10.300" y="10.600" width="3.400" height="7" rx="1.700" />
        <rect x="18.300" y="10.600" width="3.400" height="7" rx="1.700" />
      </g>
    </svg>
  );
}
