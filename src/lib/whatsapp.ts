// Conexión con WhatsApp (Baileys) y respuestas automáticas. Solo corre en el servidor.
// Baileys se importa de forma dinámica para que Next.js no intente empaquetarlo.
import path from "path";
import fs from "fs";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { messages, type NewMessage } from "@/db/schema";
import type { ReplySource } from "@/lib/bot-engine";
import { parseReplyDelay } from "@/lib/bot-config";
import { getConfig, getContact, replyFor, updateContact } from "@/lib/panel-data";
import {
  ECHO_WINDOW_MS,
  RecentKeys,
  ReplyLimiter,
  SENT_HISTORY_SIZE,
  bareJid,
  chatKeyFor,
  classifyIncoming,
  extractText,
  isSelfChat,
  toChatKey,
  toJid,
  type SentText,
} from "@/lib/whatsapp-guards";

const AUTH_FOLDER = process.env.WHATSAPP_AUTH_DIR || path.join(process.cwd(), "whatsapp-auth");

// Mucha gente manda "Hola" y enseguida la pregunta. Esperamos un momento y contestamos una sola vez.
const BURST_WAIT_MS = 1500;
const BURST_MAX_MS = 5000;
// WhatsApp quita el "escribiendo…" solo a los pocos segundos: hay que repetirlo mientras dure la espera
const TYPING_REFRESH_MS = 4000;

export type WaStatus =
  | "idle" // sin vincular, todavía no se pide un código
  | "connecting"
  | "qr_ready" // hay un código en pantalla
  | "linking" // ya escanearon el código, falta terminar
  | "connected"
  | "reconnecting" // se perdió la conexión y se está reintentando
  | "expired" // nadie escaneó el código a tiempo
  | "stopped" // se desvinculó desde el panel
  | "error";

type WhatsappState = {
  sock: any | null;
  qr: string | null;
  status: WaStatus;
  lastError: string | null;
  phoneNumber: string | null;
  hasSession: boolean; // ya se había vinculado antes: no hace falta escanear
};

type Burst = {
  sock: any;
  jid: string;
  texts: string[];
  ids: number[];
  startedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
};

type Runtime = {
  starting: boolean; // hay una conexión en curso
  manualStop: boolean; // se desvinculó desde el panel
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  reconnectAttempts: number;
  seenIds: RecentKeys; // mensajes ya procesados
  limiter: ReplyLimiter; // tope de respuestas por chat
  sentTexts: SentText[]; // textos enviados hace poco, para reconocer su eco
  bursts: Map<string, Burst>; // mensajes seguidos que se contestan juntos
};

/** Error con un mensaje pensado para mostrarse en el panel. */
export class UserError extends Error {}

// Estado global compartido por todas las rutas del servidor
const globalForWa = globalThis as typeof globalThis & {
  __waState?: WhatsappState;
  __waRuntime?: Runtime;
};

globalForWa.__waState ??= {
  sock: null,
  qr: null,
  status: "idle",
  lastError: null,
  phoneNumber: null,
  hasSession: false,
};

globalForWa.__waRuntime ??= {
  starting: false,
  manualStop: false,
  reconnectTimer: null,
  reconnectAttempts: 0,
  seenIds: new RecentKeys(),
  limiter: new ReplyLimiter(0),
  sentTexts: [],
  bursts: new Map(),
};

function runtime(): Runtime {
  return globalForWa.__waRuntime!;
}

export function getWaState(): WhatsappState {
  return globalForWa.__waState!;
}

function updateState(partial: Partial<WhatsappState>) {
  Object.assign(globalForWa.__waState!, partial);
}

/* ------------------------------ Mensajes ------------------------------ */

function ownNumber(): string {
  return getWaState().phoneNumber || "bot";
}

async function saveMessage(row: NewMessage): Promise<number> {
  const [saved] = await db.insert(messages).values(row).returning({ id: messages.id });
  return saved.id;
}

/** Anota cómo se resolvió cada mensaje recibido, para saber qué no supo contestar el bot. */
async function tagMessages(ids: number[], source: ReplySource | "paused") {
  if (ids.length === 0) return;
  const tag = JSON.stringify({ source });
  await db
    .update(messages)
    .set({ raw: sql`coalesce(${messages.raw}, '{}'::jsonb) || ${tag}::jsonb` })
    .where(inArray(messages.id, ids));
}

async function lastBotMessage(chatKey: string): Promise<string | null> {
  const [row] = await db
    .select({ body: messages.body })
    .from(messages)
    .where(
      and(
        eq(messages.toNumber, chatKey),
        eq(messages.isBot, true),
        sql`${messages.createdAt} > now() - interval '1 hour'`
      )
    )
    .orderBy(desc(messages.id))
    .limit(1);
  return row?.body ?? null;
}

/** Guarda el texto que vamos a enviar ANTES de enviarlo, para reconocer su eco. */
function rememberSent(text: string) {
  const now = Date.now();
  const r = runtime();
  r.sentTexts = [
    ...r.sentTexts.filter((sent) => now - sent.at < ECHO_WINDOW_MS),
    { text, at: now },
  ].slice(-SENT_HISTORY_SIZE);
}

async function deliver(sock: any, jid: string, chatKey: string, text: string, isBot: boolean) {
  const body = text.trim();
  rememberSent(body);
  if (isBot) await setTyping(sock, jid, false); // quita el "escribiendo…" justo antes de enviar
  await sock.sendMessage(jid, { text: body });
  await saveMessage({ fromNumber: ownNumber(), toNumber: chatKey, body, direction: "out", isBot });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Avisa a WhatsApp del estado de escritura. Si falla no pasa nada: el mensaje se manda igual. */
async function setTyping(sock: any, jid: string, typing: boolean) {
  try {
    await sock.sendPresenceUpdate(typing ? "composing" : "paused", jid);
  } catch {
    // sin importancia
  }
}

/**
 * Muestra "escribiendo…" en el chat del cliente durante `ms` milisegundos, como lo haría
 * una persona antes de contestar. Si la conexión se cae mientras tanto, devuelve false.
 */
async function typeFor(sock: any, jid: string, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  let left = ms;
  while (left > 0) {
    if (getWaState().sock !== sock) return false;
    await setTyping(sock, jid, true);
    await sleep(Math.min(left, TYPING_REFRESH_MS));
    left = until - Date.now();
  }
  return getWaState().sock === sock;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    promise
      .then(resolve, () => resolve(undefined))
      .finally(() => clearTimeout(timer));
  });
}

/** Busca en WhatsApp el número que escribieron en el panel. */
async function findJid(sock: any, phone: string): Promise<string> {
  const digits = phone.replace(/\D/g, "");
  // En México se escriben 10 dígitos, pero WhatsApp necesita la lada del país
  const full = digits.length === 10 ? `52${digits}` : digits;
  if (full.length < 11 || full.length > 15) {
    throw new UserError("Revisa el número: escribe 10 dígitos, o la lada del país seguida del número.");
  }
  const found = await withTimeout<{ jid: string; exists: boolean }[] | undefined>(
    Promise.resolve().then(() => sock.onWhatsApp(full)),
    8000
  );
  if (!found) throw new UserError("No se pudo comprobar ese número. Intenta de nuevo.");
  const match = found.find((item) => item.exists);
  if (!match) throw new UserError("Ese número no tiene WhatsApp.");
  return match.jid;
}

/** Mensaje escrito por ti desde el panel. Devuelve la clave del chat. */
export async function sendMessage(
  target: { chat: string } | { phone: string },
  text: string
): Promise<string> {
  const { sock, status } = getWaState();
  if (!sock || status !== "connected") {
    throw new UserError("WhatsApp no está vinculado, así que el mensaje no se envió.");
  }
  const jid = "chat" in target ? toJid(target.chat) : await findJid(sock, target.phone);
  const chatKey = toChatKey(jid);
  await deliver(sock, jid, chatKey, text, false);
  await updateContact(chatKey, { needsAttention: false });
  return chatKey;
}

/* ------------------------- Mensajes recibidos ------------------------- */

async function chatKeyOf(sock: any, jid: string, alt?: string): Promise<string> {
  const key = chatKeyFor(jid, alt);
  if (!key.endsWith("@lid")) return key;
  // WhatsApp no mandó el teléfono con el mensaje: quizá ya lo conocemos
  const phoneJid = await withTimeout<string | null | undefined>(
    Promise.resolve().then(() => sock?.signalRepository?.lidMapping?.getPNForLID?.(jid)),
    2000
  );
  return phoneJid ? toChatKey(phoneJid) : key;
}

async function handleIncoming(sock: any, msg: any) {
  const r = runtime();
  const now = Date.now();
  const key = msg?.key ?? {};
  const id: string | undefined = key.id || undefined;
  const jid: string | undefined = key.remoteJid || undefined;
  const alt: string | undefined = key.remoteJidAlt || undefined;

  // Nunca procesar dos veces el mismo mensaje
  if (id) {
    if (r.seenIds.has(id, now)) return;
    r.seenIds.add(id, now);
  }

  const text = extractText(msg?.message);
  const fromMe = Boolean(key.fromMe);
  const selfChat = isSelfChat([sock?.user?.id, sock?.user?.lid], jid, alt);

  const decision = classifyIncoming(
    {
      id,
      remoteJid: jid,
      fromMe,
      text,
      timestamp: msg?.messageTimestamp,
      isSelfChat: selfChat,
      recentSentTexts: r.sentTexts,
    },
    now
  );
  if (!jid || decision.action === "ignore" || decision.action === "echo") return;

  const chatKey = selfChat
    ? getWaState().phoneNumber || toChatKey(jid)
    : await chatKeyOf(sock, jid, alt);

  // Lo escribiste tú desde el teléfono: se guarda y el chat deja de estar pendiente.
  // Si estaba en pausa por pedir asesor, sigue en pausa hasta que lo reactives en el panel.
  if (decision.action === "manual") {
    await saveMessage({ fromNumber: ownNumber(), toNumber: chatKey, body: text, direction: "out", isBot: false });
    await updateContact(chatKey, { needsAttention: false });
    return;
  }

  if (fromMe) {
    // Prueba en tu propio chat ("Mensajes a ti mismo")
    await saveMessage({ fromNumber: ownNumber(), toNumber: chatKey, body: text, direction: "out", isBot: false });
    queueReply(sock, jid, chatKey, text, null);
    return;
  }

  const messageId = await saveMessage({ fromNumber: chatKey, toNumber: null, body: text, direction: "in", isBot: false });
  const name = String(msg?.pushName ?? "").trim().slice(0, 255);
  if (name && (await getContact(chatKey))?.name !== name) await updateContact(chatKey, { name });
  queueReply(sock, jid, chatKey, text, messageId);
}

/** Junta los mensajes que llegan seguidos y programa una sola respuesta. */
function queueReply(sock: any, jid: string, chatKey: string, text: string, messageId: number | null) {
  const { bursts } = runtime();
  const now = Date.now();
  const burst: Burst = bursts.get(chatKey) ?? { sock, jid, texts: [], ids: [], startedAt: now, timer: null };
  burst.sock = sock;
  burst.jid = jid;
  burst.texts.push(text);
  if (messageId !== null) burst.ids.push(messageId);
  if (burst.timer) clearTimeout(burst.timer);
  const wait = Math.max(0, Math.min(BURST_WAIT_MS, burst.startedAt + BURST_MAX_MS - now));
  burst.timer = setTimeout(() => {
    bursts.delete(chatKey);
    replyToBurst(chatKey, burst).catch((err) => console.error("[bot] error al contestar:", err));
  }, wait);
  bursts.set(chatKey, burst);
}

async function replyToBurst(chatKey: string, burst: Burst) {
  if (getWaState().sock !== burst.sock) return; // se desconectó mientras tanto

  const [config, contact] = await Promise.all([getConfig(), getContact(chatKey)]);
  if (config.bot_paused === "1" || contact?.botPaused) {
    await tagMessages(burst.ids, "paused");
    return;
  }

  const reply = await replyFor(burst.texts.join("\n"), await lastBotMessage(chatKey));
  await tagMessages(burst.ids, reply.source);
  if (reply.source === "human") {
    // Pidió hablar con una persona: el bot se pausa SOLO en este chat hasta que lo reactives.
    // Los demás chats siguen con el bot. El aviso al cliente se manda una sola vez.
    await updateContact(chatKey, { needsAttention: true, botPaused: true });
  }
  if (!reply.text) return;

  // Tope por chat: red de seguridad por si dos bots se contestan entre sí
  if (!runtime().limiter.allow(chatKey)) {
    console.warn(`[bot] tope de respuestas alcanzado en ${chatKey}; no se contesta`);
    await updateContact(chatKey, { needsAttention: true });
    return;
  }

  // El tiempo de respuesta configurado se cuenta desde que llegó el primer mensaje
  const delayMs = parseReplyDelay(config.reply_delay) * 1000;
  const remaining = burst.startedAt + delayMs - Date.now();
  if (remaining > 0 && !(await typeFor(burst.sock, burst.jid, remaining))) return;

  await deliver(burst.sock, burst.jid, chatKey, reply.text, true);
}

export async function onMessagesUpsert(sock: any, upsert: any) {
  if (getWaState().sock !== sock) return; // evento de una conexión anterior
  // "notify" = mensajes nuevos. Cualquier otro tipo es historial: nunca se contesta.
  if (upsert?.type !== "notify") return;
  for (const msg of upsert.messages ?? []) {
    try {
      await handleIncoming(sock, msg);
    } catch (err) {
      console.error("[bot] error procesando mensaje:", err);
    }
  }
}

/* ------------------------------ Conexión ------------------------------ */

function hasSavedSession(): boolean {
  try {
    const creds = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ path.join(AUTH_FOLDER, "creds.json"), "utf8"));
    return Boolean(creds?.me?.id);
  } catch {
    return false;
  }
}

/** Borra la sesión guardada para que la siguiente conexión pida un código nuevo. */
function clearAuthFolder() {
  try {
    if (!fs.existsSync(/* turbopackIgnore: true */ AUTH_FOLDER)) return;
    for (const file of fs.readdirSync(/* turbopackIgnore: true */ AUTH_FOLDER)) {
      fs.rmSync(path.join(/* turbopackIgnore: true */ AUTH_FOLDER, file), { recursive: true, force: true });
    }
  } catch (err) {
    console.error("[bot] no se pudo borrar la sesión:", err);
  }
}

function cancelReconnect() {
  const r = runtime();
  if (r.reconnectTimer) clearTimeout(r.reconnectTimer);
  r.reconnectTimer = null;
}

function scheduleReconnect(ms: number) {
  cancelReconnect();
  runtime().reconnectTimer = setTimeout(() => {
    runtime().reconnectTimer = null;
    connectToWhatsApp().catch((err) => console.error("[bot] reconexión fallida:", err));
  }, ms);
}

type CloseReasons = {
  loggedOut: number;
  connectionReplaced: number;
  restartRequired: number;
  timedOut: number;
  forbidden: number;
};

export function onConnectionUpdate(sock: any, update: any, reasons: CloseReasons) {
  if (getWaState().sock !== sock) return; // evento de una conexión anterior
  const r = runtime();

  if (update.qr) updateState({ qr: update.qr, status: "qr_ready" });
  if (update.isNewLogin) updateState({ qr: null, status: "linking", hasSession: true });

  if (update.connection === "open") {
    r.reconnectAttempts = 0;
    updateState({
      status: "connected",
      phoneNumber: bareJid(sock.user?.id ?? "").split("@")[0] || null,
      hasSession: true,
      qr: null,
      lastError: null,
    });
    return;
  }
  if (update.connection !== "close") return;

  const code: number | undefined = update.lastDisconnect?.error?.output?.statusCode;
  const wasShowingCode = getWaState().status === "qr_ready";
  updateState({ sock: null, qr: null, phoneNumber: null });

  if (r.manualStop) {
    updateState({ status: "stopped", lastError: null });
  } else if (code === reasons.restartRequired) {
    // Paso normal justo después de escanear: WhatsApp pide abrir la conexión otra vez
    updateState({ status: "linking" });
    scheduleReconnect(300);
  } else if (code === reasons.loggedOut) {
    clearAuthFolder();
    r.reconnectAttempts = 0;
    updateState({
      status: "idle",
      hasSession: false,
      lastError: "WhatsApp cerró la sesión. Escanea el código otra vez.",
    });
  } else if (code === reasons.connectionReplaced) {
    // Reconectar aquí haría que las dos sesiones se desconecten una a otra sin parar
    updateState({
      status: "error",
      lastError: "Esta cuenta se abrió en otra copia del bot. Cierra la otra y vuelve a conectar.",
    });
  } else if (code === reasons.forbidden) {
    updateState({ status: "error", lastError: "WhatsApp rechazó la conexión de esta cuenta." });
  } else if (wasShowingCode && code === reasons.timedOut) {
    updateState({ status: "expired", lastError: null });
  } else {
    r.reconnectAttempts += 1;
    if (!getWaState().hasSession && r.reconnectAttempts >= 3) {
      r.reconnectAttempts = 0;
      updateState({ status: "error", lastError: "No hay conexión con WhatsApp en este momento." });
      return;
    }
    updateState({ status: "reconnecting" });
    scheduleReconnect(Math.min(3000 * r.reconnectAttempts, 30000));
  }
}

export async function connectToWhatsApp() {
  const r = runtime();
  const current = getWaState();

  // Nunca dos conexiones a la vez: se desconectan entre sí y duplican respuestas
  if (r.starting || current.sock) return;

  cancelReconnect();
  r.manualStop = false;
  r.starting = true;
  const resuming = current.status === "linking" || current.status === "reconnecting";
  updateState({
    status: resuming ? current.status : "connecting",
    qr: null,
    // Si WhatsApp cerró la sesión, el motivo se sigue viendo junto al código nuevo
    lastError: current.status === "idle" ? current.lastError : null,
  });

  try {
    fs.mkdirSync(/* turbopackIgnore: true */ AUTH_FOLDER, { recursive: true });
    const baileys = await import("@whiskeysockets/baileys");
    const pino = (await import("pino")).default;
    const logger = pino({ level: "silent" });

    const { state, saveCreds } = await baileys.useMultiFileAuthState(AUTH_FOLDER);
    const { version } = await baileys.fetchLatestBaileysVersion();

    const sock = baileys.makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: baileys.makeCacheableSignalKeyStore(state.keys, logger as any),
      },
      logger,
      printQRInTerminal: false,
      browser: ["WhatsApp Bot", "Chrome", "1.0"],
    });

    updateState({ sock, hasSession: Boolean(state.creds.me?.id) });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", (update: any) =>
      onConnectionUpdate(sock, update, baileys.DisconnectReason)
    );
    sock.ev.on("messages.upsert", (upsert: any) => {
      void onMessagesUpsert(sock, upsert);
    });
  } catch (err) {
    console.error("[bot] error al conectar:", err);
    updateState({ sock: null, status: "error", lastError: "No hay conexión con WhatsApp en este momento." });
  } finally {
    r.starting = false;
  }
}

/** Al arrancar el servidor, retoma la sesión guardada para que el bot siga contestando solo. */
export function resumeSession() {
  if (!hasSavedSession()) return;
  updateState({ hasSession: true });
  connectToWhatsApp().catch((err) => console.error("[bot] no se pudo retomar la sesión:", err));
}

export async function logoutWhatsApp() {
  const r = runtime();
  r.manualStop = true; // evita que se reconecte solo después de desvincular
  cancelReconnect();
  r.bursts.forEach((burst) => burst.timer && clearTimeout(burst.timer));
  r.bursts.clear();

  const sock = getWaState().sock;
  if (sock) {
    // logout() también quita este dispositivo de la lista en el teléfono
    await withTimeout(Promise.resolve().then(() => sock.logout()), 8000);
    try {
      sock.end(undefined);
    } catch {
      // ya estaba cerrado
    }
  }

  clearAuthFolder();
  updateState({
    sock: null,
    qr: null,
    status: "stopped",
    phoneNumber: null,
    hasSession: false,
    lastError: null,
  });
}
