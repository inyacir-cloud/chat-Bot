// Lógica pura (sin dependencias) que decide qué mensajes de WhatsApp se responden.
// Está separada de Baileys para poder probarla y para evitar bucles, es decir,
// que el bot se responda a sí mismo.

// Mensajes más viejos que esto (historial o reconexión) no se responden
export const MESSAGE_MAX_AGE_MS = 2 * 60 * 1000;
// Ventana para reconocer el eco de un mensaje que enviamos nosotros
export const ECHO_WINDOW_MS = 5 * 60 * 1000;
// Cuántos textos enviados recordamos para reconocer ecos
export const SENT_HISTORY_SIZE = 500;

export type SentText = { text: string; at: number };

export type IncomingAction = "ignore" | "echo" | "manual" | "reply";

export type IncomingDecision = { action: IncomingAction; reason: string };

export type IncomingInput = {
  id?: string | null;
  remoteJid?: string | null;
  fromMe?: boolean | null;
  text: string;
  timestamp?: unknown;
  isSelfChat: boolean;
  recentSentTexts: SentText[];
};

/** Quita el sufijo de dispositivo: "5215512345678:12@s.whatsapp.net" -> "5215512345678@s.whatsapp.net" */
export function bareJid(jid: string): string {
  return jid.replace(/:\d+@/, "@");
}

/** Grupos, listas de difusión, estados y canales: el bot no responde ahí. */
export function isGroupOrBroadcast(jid: string): boolean {
  return (
    jid.endsWith("@g.us") ||
    jid.endsWith("@broadcast") ||
    jid.endsWith("@newsletter")
  );
}

/** Clave de la conversación en la base de datos: el número para contactos normales. */
export function toChatKey(jid: string): string {
  return bareJid(jid).replace(/@(s\.whatsapp\.net|c\.us)$/, "");
}

/**
 * WhatsApp a veces identifica a un cliente con un código interno (@lid) en vez de su
 * teléfono, y manda el teléfono en `alt`. Usamos el teléfono siempre que lo haya, para que
 * cada cliente tenga un solo chat en el panel.
 */
export function chatKeyFor(jid: string, alt?: string | null): string {
  const phoneJid = [jid, alt].find((j) => typeof j === "string" && j.endsWith("@s.whatsapp.net"));
  return toChatKey(phoneJid ?? jid);
}

/** JID al que se envía un mensaje: acepta número (con o sin +, espacios) o un JID completo. */
export function toJid(target: string): string {
  const t = target.trim();
  if (t.includes("@")) return bareJid(t);
  return `${t.replace(/\D/g, "")}@s.whatsapp.net`;
}

/** ¿El chat es el propio número (el chat "Mensajes a ti mismo")? */
export function isSelfChat(
  mine: Array<string | null | undefined>,
  ...jids: Array<string | null | undefined>
): boolean {
  const own = mine
    .filter((j): j is string => typeof j === "string" && j.length > 0)
    .map(bareJid);
  return jids.some(
    (j) => typeof j === "string" && j.length > 0 && own.includes(bareJid(j))
  );
}

function toSeconds(value: unknown): number {
  if (typeof value === "number") return value;
  if (value !== null && value !== undefined) {
    const n = Number(String(value));
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

/** Mensaje demasiado antiguo (historial o reconexión): no se responde. */
export function isTooOld(timestamp: unknown, now: number = Date.now()): boolean {
  const seconds = toSeconds(timestamp);
  if (!seconds) return false;
  return now - seconds * 1000 > MESSAGE_MAX_AGE_MS;
}

/** Texto de un mensaje de WhatsApp, sin importar el envoltorio (efímeros, ver una vez, etc.). */
export function extractText(message: any): string {
  let m = message;
  for (let i = 0; i < 5 && m; i++) {
    const inner =
      m.ephemeralMessage?.message ??
      m.viewOnceMessage?.message ??
      m.viewOnceMessageV2?.message ??
      m.documentWithCaptionMessage?.message;
    if (!inner) break;
    m = inner;
  }
  const text =
    m?.conversation ||
    m?.extendedTextMessage?.text ||
    m?.imageMessage?.caption ||
    m?.videoMessage?.caption ||
    m?.buttonsResponseMessage?.selectedDisplayText ||
    m?.listResponseMessage?.title ||
    m?.templateButtonReplyMessage?.selectedDisplayText ||
    "";
  return String(text).trim();
}

/** ¿Este texto lo enviamos nosotros hace poco? Sirve para reconocer el eco. */
export function isRecentSentText(
  sent: SentText[],
  text: string,
  now: number = Date.now()
): boolean {
  const t = text.trim();
  return sent.some((s) => s.text === t && now - s.at < ECHO_WINDOW_MS);
}

/**
 * Decide qué hacer con un mensaje entrante:
 * - ignore: no se procesa (grupo, sin texto, antiguo, sin id)
 * - echo: es el eco de un mensaje que enviamos nosotros -> NUNCA responder (evita el bucle)
 * - manual: lo escribiste tú desde el teléfono a un cliente -> solo se guarda
 * - reply: mensaje de un cliente (o prueba en tu propio chat) -> se guarda y se responde
 */
export function classifyIncoming(
  input: IncomingInput,
  now: number = Date.now()
): IncomingDecision {
  if (!input.id || !input.remoteJid) return { action: "ignore", reason: "sin-id" };
  if (isGroupOrBroadcast(input.remoteJid)) {
    return { action: "ignore", reason: "grupo-o-difusion" };
  }
  if (!input.text) return { action: "ignore", reason: "sin-texto" };
  if (isTooOld(input.timestamp, now)) {
    return { action: "ignore", reason: "mensaje-antiguo" };
  }
  if (input.fromMe) {
    if (isRecentSentText(input.recentSentTexts, input.text, now)) {
      return { action: "echo", reason: "eco-del-bot" };
    }
    if (input.isSelfChat) return { action: "reply", reason: "prueba-en-chat-propio" };
    return { action: "manual", reason: "escrito-desde-el-telefono" };
  }
  return { action: "reply", reason: "cliente" };
}

/** Registro de IDs ya procesados (evita procesar dos veces el mismo mensaje). */
export class RecentKeys {
  private seen: Map<string, number> = new Map();
  private ttlMs: number;
  private maxSize: number;

  constructor(ttlMs: number = 10 * 60 * 1000, maxSize: number = 5000) {
    this.ttlMs = ttlMs;
    this.maxSize = maxSize;
  }

  has(key: string, now: number = Date.now()): boolean {
    const at = this.seen.get(key);
    return at !== undefined && now - at < this.ttlMs;
  }

  add(key: string, now: number = Date.now()): void {
    this.seen.set(key, now);
    if (this.seen.size > this.maxSize) {
      for (const [k, at] of Array.from(this.seen.entries())) {
        if (now - at >= this.ttlMs) this.seen.delete(k);
      }
      const excess = this.seen.size - this.maxSize;
      if (excess > 0) {
        Array.from(this.seen.keys())
          .slice(0, excess)
          .forEach((k) => this.seen.delete(k));
      }
    }
  }
}

/**
 * Límite de respuestas por chat (red de seguridad contra bucles entre bots):
 * - mínimo `minGapMs` entre dos respuestas al mismo chat
 * - máximo `maxPerWindow` respuestas por chat dentro de `windowMs`
 */
export class ReplyLimiter {
  private history: Map<string, number[]> = new Map();
  private minGapMs: number;
  private maxPerWindow: number;
  private windowMs: number;

  constructor(
    minGapMs: number = 1000,
    maxPerWindow: number = 15,
    windowMs: number = 5 * 60 * 1000
  ) {
    this.minGapMs = minGapMs;
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
  }

  /** true: se puede responder a este chat ahora. false: bloqueado. */
  allow(chat: string, now: number = Date.now()): boolean {
    const recent = (this.history.get(chat) ?? []).filter(
      (t) => now - t < this.windowMs
    );
    const last = recent.length > 0 ? recent[recent.length - 1] : undefined;
    const tooSoon = last !== undefined && now - last < this.minGapMs;
    const tooMany = recent.length >= this.maxPerWindow;
    if (tooSoon || tooMany) {
      this.history.set(chat, recent);
      return false;
    }
    recent.push(now);
    this.history.set(chat, recent);
    if (this.history.size > 500) this.prune(now);
    return true;
  }

  private prune(now: number): void {
    for (const [chat, times] of Array.from(this.history.entries())) {
      const last = times.length > 0 ? times[times.length - 1] : undefined;
      if (last === undefined || now - last >= this.windowMs) {
        this.history.delete(chat);
      }
    }
  }
}
