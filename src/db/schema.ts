import {
  pgTable,
  serial,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  jsonb,
} from "drizzle-orm/pg-core";

export const faqs = pgTable("faqs", {
  id: serial("id").primaryKey(),
  keywords: text("keywords").notNull(), // palabras clave separadas por coma
  question: varchar("question", { length: 255 }).notNull(),
  answer: text("answer").notNull(),
  priority: integer("priority").default(0),
  active: boolean("active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const prices = pgTable("prices", {
  id: serial("id").primaryKey(),
  productCode: varchar("product_code", { length: 50 }), // nombre corto o código
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  price: varchar("price", { length: 50 }).notNull(),
  currency: varchar("currency", { length: 10 }).default("MXN"),
  keywords: text("keywords"), // palabras clave para búsqueda
  active: boolean("active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  fromNumber: varchar("from_number", { length: 50 }).notNull(),
  toNumber: varchar("to_number", { length: 50 }),
  body: text("body").notNull(),
  direction: varchar("direction", { length: 10 }).notNull(), // 'in' | 'out'
  isBot: boolean("is_bot").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  raw: jsonb("raw"),
});

export const botConfig = pgTable("bot_config", {
  id: serial("id").primaryKey(),
  key: varchar("key", { length: 100 }).notNull().unique(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Lo que el panel recuerda de cada chat de WhatsApp
export const contacts = pgTable("contacts", {
  chatKey: varchar("chat_key", { length: 80 }).primaryKey(),
  name: varchar("name", { length: 255 }),
  botPaused: boolean("bot_paused").notNull().default(false), // lo atiendes tú, el bot no contesta
  needsAttention: boolean("needs_attention").notNull().default(false), // pidió hablar con una persona
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Faq = typeof faqs.$inferSelect;
export type NewFaq = typeof faqs.$inferInsert;
export type Price = typeof prices.$inferSelect;
export type NewPrice = typeof prices.$inferInsert;
export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
export type Contact = typeof contacts.$inferSelect;
