import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { faqs, prices } from "@/db/schema";
import { fail, ok, readBody, textField } from "@/lib/api";
import { isSamplePrice } from "@/lib/sample-data";

export const dynamic = "force-dynamic";

const MAX_ITEMS = 300;

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? (value.filter((item) => item && typeof item === "object") as Row[]).slice(0, MAX_ITEMS) : [];
const idOf = (value: unknown) => (Number.isInteger(value) && Number(value) > 0 ? Number(value) : null);

/** Guarda lo que se revisó en el panel: agrega lo nuevo y actualiza lo que ya existía. */
export async function POST(req: Request) {
  const body = await readBody(req);

  const newPrices = rows(body.prices).map((item) => ({
    existingId: idOf(item.existingId),
    name: textField(item.name, 255) ?? "",
    price: textField(item.price, 50) ?? "",
    currency: /^(MXN|USD|EUR)$/.test(String(item.currency)) ? String(item.currency) : "MXN",
    description: textField(item.description, 2000) ?? "",
    keywords: textField(item.keywords, 2000) ?? "",
  }));
  const newFaqs = rows(body.faqs).map((item) => ({
    existingId: idOf(item.existingId),
    question: textField(item.question, 255) ?? "",
    keywords: textField(item.keywords, 2000) ?? "",
    answer: textField(item.answer, 4000) ?? "",
    priority: Number.isFinite(Number(item.priority)) ? Math.round(Number(item.priority)) : 3,
  }));

  if (newPrices.some((item) => !item.name || !item.price)) {
    return fail("Hay un producto sin nombre o sin precio. Complétalo o desmárcalo.");
  }
  if (newFaqs.some((item) => !item.question || !item.keywords || !item.answer)) {
    return fail("Hay una respuesta sin pregunta, sin palabras clave o sin texto. Complétala o desmárcala.");
  }
  if (newPrices.length === 0 && newFaqs.length === 0 && body.removeSamplePrices !== true) {
    return fail("No hay nada marcado para guardar.");
  }

  const result = await db.transaction(async (tx) => {
    const counts = { addedPrices: 0, updatedPrices: 0, addedFaqs: 0, updatedFaqs: 0, removedSamples: 0 };
    const touched: number[] = [];

    for (const { existingId, ...item } of newPrices) {
      const values = {
        price: item.price,
        currency: item.currency,
        ...(item.description ? { description: item.description } : {}),
      };
      const updated = existingId
        ? await tx.update(prices).set(values).where(eq(prices.id, existingId)).returning({ id: prices.id })
        : [];
      if (updated.length > 0) {
        touched.push(updated[0].id);
        counts.updatedPrices++;
        continue;
      }
      await tx.insert(prices).values({
        name: item.name,
        price: item.price,
        currency: item.currency,
        description: item.description || null,
        keywords: item.keywords || null,
      });
      counts.addedPrices++;
    }

    for (const { existingId, ...item } of newFaqs) {
      const [current] = existingId ? await tx.select().from(faqs).where(eq(faqs.id, existingId)).limit(1) : [];
      if (current) {
        // Conserva las palabras clave que ya servían y suma las nuevas
        const words = new Set(`${current.keywords},${item.keywords}`.split(",").map((word) => word.trim()).filter(Boolean));
        await tx
          .update(faqs)
          .set({ question: item.question, answer: item.answer, keywords: Array.from(words).slice(0, 30).join(", ") })
          .where(eq(faqs.id, current.id));
        counts.updatedFaqs++;
        continue;
      }
      await tx.insert(faqs).values(item);
      counts.addedFaqs++;
    }

    if (body.removeSamplePrices === true) {
      const all = await tx.select().from(prices);
      const samples = all.filter((item) => isSamplePrice(item) && !touched.includes(item.id)).map((item) => item.id);
      if (samples.length > 0) await tx.delete(prices).where(inArray(prices.id, samples));
      counts.removedSamples = samples.length;
    }
    return counts;
  });

  return ok(result);
}
