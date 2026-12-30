// Formatos compartidos por el bot y el panel.

/** "1299" -> "$1,299 MXN". Si no es un número ("Desde 500", "A cotizar") se deja como está. */
export function formatPrice(price: string, currency?: string | null): string {
  const { amount, unit } = splitPrice(price, currency);
  return unit ? `${amount} ${unit}` : amount;
}

export function splitPrice(
  price: string,
  currency?: string | null
): { amount: string; unit: string | null } {
  const clean = price.trim().replace(/^\$\s*/, "");
  const isNumber = /^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(clean);
  if (!isNumber) return { amount: price.trim(), unit: null };

  const value = Number(clean.replace(/,/g, ""));
  const digits = new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
  const unit = currency || "MXN";
  return { amount: `${unit === "EUR" ? "€" : "$"}${digits}`, unit };
}

/** "5215512345678" -> "+52 55 1234 5678" */
export function formatPhone(digits: string): string {
  const mx = digits.match(/^521?(\d{10})$/);
  if (!mx) return `+${digits}`;
  const n = mx[1];
  // CDMX, Guadalajara y Monterrey tienen lada de 2 dígitos; el resto, de 3
  return /^(55|56|33|81)/.test(n)
    ? `+52 ${n.slice(0, 2)} ${n.slice(2, 6)} ${n.slice(6)}`
    : `+52 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
}

/** Nombre visible de un chat: el del contacto, su teléfono o, si WhatsApp lo oculta, "Cliente 1234". */
export function chatTitle(chat: { key: string; name?: string | null }): string {
  if (chat.name) return chat.name;
  if (chat.key.includes("@")) return `Cliente ${chat.key.replace(/\D/g, "").slice(-4)}`;
  return formatPhone(chat.key);
}

export function clockTime(date: Date): string {
  return date.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
}

function daysAgo(date: Date, now: Date): number {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((start(now) - start(date)) / 86_400_000);
}

/** Para listas: "ahora", "12 min", "6:30 p.m.", "ayer", "lunes", "12 dic" */
export function shortTime(date: Date, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `${minutes} min`;
  const days = daysAgo(date, now);
  if (days === 0) return clockTime(date);
  if (days === 1) return "ayer";
  if (days < 7) return date.toLocaleDateString("es-MX", { weekday: "long" });
  return date.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

/** Para frases: "hace 12 min", "hoy a las 6:30 p.m.", "ayer", "el lunes", "el 12 dic" */
export function sinceTime(date: Date, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "hace un momento";
  if (minutes < 60) return `hace ${minutes} min`;
  const days = daysAgo(date, now);
  if (days === 0) return `hoy a las ${clockTime(date)}`;
  return days === 1 ? "ayer" : `el ${shortTime(date, now)}`;
}

/** Separador de días dentro de un chat: "Hoy", "Ayer", "lunes 12 de enero" */
export function dayLabel(date: Date, now: Date = new Date()): string {
  const days = daysAgo(date, now);
  if (days === 0) return "Hoy";
  if (days === 1) return "Ayer";
  return date.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
}
