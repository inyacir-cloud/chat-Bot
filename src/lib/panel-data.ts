// Consultas a la base de datos que comparten el bot, la API y las páginas del panel.
import { and, asc, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { botConfig, contacts, faqs, messages, prices, type Contact } from "@/db/schema";
import { CONFIG_DEFAULTS, CONFIG_KEYS, type BotConfig, type ConfigKey } from "@/lib/bot-config";
import { answer, normalizeText, type BotReply, type EngineData } from "@/lib/bot-engine";
import { isSampleFaq, isSamplePrice } from "@/lib/sample-data";

/* ------------------------------ Ajustes ------------------------------ */

export async function getConfig(): Promise<BotConfig> {
  const rows = await db.select().from(botConfig);
  const config = { ...CONFIG_DEFAULTS };
  for (const row of rows) {
    if (CONFIG_KEYS.includes(row.key as ConfigKey)) config[row.key as ConfigKey] = row.value;
  }
  return config;
}

export async function saveConfig(values: Partial<BotConfig>): Promise<void> {
  for (const key of CONFIG_KEYS) {
    const value = values[key];
    if (typeof value !== "string") continue;
    await db
      .insert(botConfig)
      .values({ key, value })
      .onConflictDoUpdate({ target: botConfig.key, set: { value, updatedAt: new Date() } });
  }
}

/* ----------------------------- Respuestas ----------------------------- */

export function listFaqs() {
  return db.select().from(faqs).orderBy(desc(faqs.priority), asc(faqs.id));
}

export function listPrices() {
  return db.select().from(prices).orderBy(asc(prices.id));
}

async function loadEngineData(): Promise<EngineData> {
  const [faqRows, priceRows, config] = await Promise.all([listFaqs(), listPrices(), getConfig()]);
  return { faqs: faqRows, prices: priceRows, config };
}

/** Lo que el bot contestaría a este mensaje. La usan el bot real y "Probar". */
export async function replyFor(text: string, previous?: string | null): Promise<BotReply> {
  return answer(text, await loadEngineData(), previous);
}

/* ------------------------------- Chats ------------------------------- */

export type ChatSummary = {
  key: string;
  name: string | null;
  lastBody: string;
  lastFromMe: boolean;
  lastIsBot: boolean;
  at: number;
  paused: boolean;
  attention: boolean;
};

export async function listChats(limit = 200): Promise<ChatSummary[]> {
  const { rows } = await db.execute<{
    chat_key: string;
    name: string | null;
    body: string;
    direction: string;
    is_bot: boolean | null;
    at: string;
    paused: boolean;
    attention: boolean;
  }>(sql`
    WITH chat_messages AS (
      SELECT id, body, direction, is_bot, created_at,
             CASE WHEN direction = 'in' THEN from_number ELSE to_number END AS chat_key
      FROM messages
    ), last_message AS (
      SELECT DISTINCT ON (chat_key) chat_key, body, direction, is_bot,
             extract(epoch FROM created_at) * 1000 AS at
      FROM chat_messages
      WHERE chat_key IS NOT NULL
        AND chat_key NOT IN ('sim-user', 'bot')
        AND chat_key !~ '@(g[.]us|broadcast|newsletter)$'
      ORDER BY chat_key, id DESC
    )
    SELECT l.chat_key, l.body, l.direction, l.is_bot, l.at, c.name,
           coalesce(c.bot_paused, false) AS paused,
           coalesce(c.needs_attention, false) AS attention
    FROM last_message l
    LEFT JOIN contacts c ON c.chat_key = l.chat_key
    ORDER BY l.at DESC
    LIMIT ${limit}
  `);
  return rows.map((row) => ({
    key: row.chat_key,
    name: row.name,
    lastBody: row.body,
    lastFromMe: row.direction === "out",
    lastIsBot: Boolean(row.is_bot),
    at: Number(row.at),
    paused: row.paused,
    attention: row.attention,
  }));
}

export type ThreadMessage = {
  id: number;
  body: string;
  fromMe: boolean;
  isBot: boolean;
  at: number;
  /** Cuántas veces seguidas se mandó el mismo mensaje. */
  repeats: number;
};

export type Thread = { messages: ThreadMessage[]; hasMore: boolean };

/** Mensajes de un chat, del más antiguo al más nuevo. Los repetidos seguidos se juntan en uno. */
export async function getThread(key: string, before?: number, limit = 60): Promise<Thread> {
  const { rows } = await db.execute<{
    id: number;
    body: string;
    direction: string;
    is_bot: boolean;
    at: string;
    repeats: string;
  }>(sql`
    WITH thread AS (
      SELECT id, body, direction, coalesce(is_bot, false) AS is_bot, created_at,
             row_number() OVER (ORDER BY id)
               - row_number() OVER (PARTITION BY body, direction, coalesce(is_bot, false) ORDER BY id) AS run
      FROM messages
      WHERE (direction = 'in' AND from_number = ${key}) OR (direction = 'out' AND to_number = ${key})
    )
    SELECT min(id)::int AS id, body, direction, is_bot,
           extract(epoch FROM max(created_at)) * 1000 AS at, count(*) AS repeats
    FROM thread
    GROUP BY run, body, direction, is_bot
    HAVING min(id) < ${before ?? 2_147_483_647}
    ORDER BY min(id) DESC
    LIMIT ${limit + 1}
  `);
  return {
    hasMore: rows.length > limit,
    messages: rows
      .slice(0, limit)
      .reverse()
      .map((row) => ({
        id: row.id,
        body: row.body,
        fromMe: row.direction === "out",
        isBot: row.is_bot,
        at: Number(row.at),
        repeats: Number(row.repeats),
      })),
  };
}

export async function getContact(key: string): Promise<Contact | null> {
  const [row] = await db.select().from(contacts).where(eq(contacts.chatKey, key)).limit(1);
  return row ?? null;
}

export async function updateContact(
  key: string,
  values: Partial<Pick<Contact, "name" | "botPaused" | "needsAttention">>
): Promise<void> {
  await db
    .insert(contacts)
    .values({ chatKey: key, ...values })
    .onConflictDoUpdate({ target: contacts.chatKey, set: { ...values, updatedAt: new Date() } });
}

/** Borra el historial del panel. En WhatsApp no se borra nada. */
export async function deleteChat(key: string): Promise<void> {
  await db.delete(messages).where(or(eq(messages.fromNumber, key), eq(messages.toNumber, key)));
  await db.delete(contacts).where(eq(contacts.chatKey, key));
}

export async function countNeedingAttention(): Promise<number> {
  return db.$count(contacts, eq(contacts.needsAttention, true));
}

/* ------------------------------- Inicio ------------------------------- */

export type Unanswered = { ids: number[]; text: string; times: number; at: number };

export type Overview = {
  today: { customers: number; replies: number };
  attention: ChatSummary[];
  unanswered: Unanswered[];
  samples: { prices: number; faqs: number };
  chats: ChatSummary[];
};

function validTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("es-MX", { timeZone });
    return timeZone;
  } catch {
    return "America/Mexico_City";
  }
}

/** Mensajes recientes que el bot no supo contestar y que seguiría sin saber contestar hoy. */
async function listUnanswered(data: EngineData): Promise<Unanswered[]> {
  const rows = await db
    .select({ id: messages.id, body: messages.body, createdAt: messages.createdAt })
    .from(messages)
    .where(
      and(
        eq(messages.direction, "in"),
        ne(messages.fromNumber, "sim-user"),
        sql`${messages.fromNumber} NOT LIKE '%@g.us'`,
        sql`${messages.createdAt} > now() - interval '14 days'`,
        sql`coalesce(${messages.raw}->>'source', 'default') = 'default'`,
        sql`${messages.raw}->>'dismissed' IS NULL`
      )
    )
    .orderBy(desc(messages.id))
    .limit(400);

  const groups = new Map<string, Unanswered>();
  for (const row of rows) {
    const key = normalizeText(row.body);
    if (key.replace(/[^a-z]/g, "").length < 4) continue;
    if (answer(row.body, data).source !== "default") continue;
    const group = groups.get(key);
    if (group) {
      group.ids.push(row.id);
      group.times += 1;
    } else {
      groups.set(key, { ids: [row.id], text: row.body, times: 1, at: row.createdAt?.getTime() ?? 0 });
    }
  }
  return Array.from(groups.values()).slice(0, 12);
}

export async function getOverview(timeZone = "America/Mexico_City"): Promise<Overview> {
  const tz = validTimeZone(timeZone);
  const [data, chats, today] = await Promise.all([
    loadEngineData(),
    listChats(),
    db.execute<{ customers: string; replies: string }>(sql`
      SELECT count(DISTINCT from_number) FILTER (WHERE direction = 'in') AS customers,
             count(*) FILTER (WHERE direction = 'out' AND is_bot) AS replies
      FROM messages
      WHERE (created_at AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::date = (now() AT TIME ZONE ${tz})::date
        AND from_number <> 'sim-user'
        AND coalesce(to_number, '') <> 'sim-user'
        AND from_number NOT LIKE '%@g.us'
    `),
  ]);
  return {
    today: {
      customers: Number(today.rows[0]?.customers ?? 0),
      replies: Number(today.rows[0]?.replies ?? 0),
    },
    attention: chats.filter((chat) => chat.attention),
    unanswered: await listUnanswered(data),
    samples: {
      prices: data.prices.filter((price) => price.active !== false && isSamplePrice(price)).length,
      faqs: data.faqs.filter((faq) => faq.active !== false && isSampleFaq(faq)).length,
    },
    chats: chats.slice(0, 6),
  };
}

export async function dismissUnanswered(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(messages)
    .set({ raw: sql`coalesce(${messages.raw}, '{}'::jsonb) || '{"dismissed": true}'::jsonb` })
    .where(inArray(messages.id, ids));
}
