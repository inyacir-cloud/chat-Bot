import { db } from "@/db";
import { faqs, prices } from "@/db/schema";
import { fail, ok, readBody } from "@/lib/api";
import { SAMPLE_FAQS, SAMPLE_PRICES } from "@/lib/sample-data";

export const dynamic = "force-dynamic";

/** Carga datos de ejemplo, solo si la sección está vacía. */
export async function POST(req: Request) {
  const { what } = await readBody(req);
  if (what === "faqs") {
    if ((await db.$count(faqs)) > 0) return fail("Ya tienes respuestas guardadas.");
    await db.insert(faqs).values(
      SAMPLE_FAQS.map(({ question, keywords, answer, priority }) => ({ question, keywords, answer, priority }))
    );
    return ok();
  }
  if (what === "prices") {
    if ((await db.$count(prices)) > 0) return fail("Ya tienes precios guardados.");
    await db.insert(prices).values(SAMPLE_PRICES);
    return ok();
  }
  return fail("Falta indicar qué ejemplos cargar.");
}
