import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { faqs } from "@/db/schema";
import { boolField, defined, fail, idParam, ok, readBody, textField } from "@/lib/api";
import { listFaqs } from "@/lib/panel-data";

export const dynamic = "force-dynamic";

function fields(body: Record<string, unknown>) {
  const priority = Number(body.priority);
  return {
    question: textField(body.question, 255),
    keywords: textField(body.keywords, 2000),
    answer: textField(body.answer, 4000),
    priority: body.priority !== undefined && Number.isFinite(priority) ? Math.round(priority) : undefined,
    active: boolField(body.active),
  };
}

export async function GET(req: Request) {
  const id = idParam(req);
  if (!id) return NextResponse.json(await listFaqs());
  const [faq] = await db.select().from(faqs).where(eq(faqs.id, id)).limit(1);
  return faq ? NextResponse.json(faq) : fail("Esa respuesta ya no existe.", 404);
}

export async function POST(req: Request) {
  const { question, keywords, answer, priority, active } = fields(await readBody(req));
  if (!question || !keywords || !answer) {
    return fail("Faltan la pregunta, las palabras clave o la respuesta.");
  }
  const [faq] = await db
    .insert(faqs)
    .values({ question, keywords, answer, priority: priority ?? 0, active: active ?? true })
    .returning();
  return ok({ faq });
}

export async function PUT(req: Request) {
  const body = await readBody(req);
  const values = defined(fields(body));
  if (!Number(body.id) || Object.keys(values).length === 0) return fail("No hay cambios que guardar.");
  if ([values.question, values.keywords, values.answer].includes("")) {
    return fail("La pregunta, las palabras clave y la respuesta no pueden quedar vacías.");
  }
  const [faq] = await db.update(faqs).set(values).where(eq(faqs.id, Number(body.id))).returning();
  return faq ? ok({ faq }) : fail("Esa respuesta ya no existe.", 404);
}

export async function DELETE(req: Request) {
  const id = idParam(req);
  if (!id) return fail("Falta indicar qué respuesta eliminar.");
  await db.delete(faqs).where(eq(faqs.id, id));
  return ok();
}
