import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { prices } from "@/db/schema";
import { boolField, defined, fail, idParam, ok, readBody, textField } from "@/lib/api";
import { listPrices } from "@/lib/panel-data";

export const dynamic = "force-dynamic";

function fields(body: Record<string, unknown>) {
  return {
    name: textField(body.name, 255),
    price: textField(typeof body.price === "number" ? String(body.price) : body.price, 50),
    currency: textField(body.currency, 10),
    description: textField(body.description, 2000),
    keywords: textField(body.keywords, 2000),
    productCode: textField(body.productCode, 50),
    active: boolField(body.active),
  };
}

export async function GET(req: Request) {
  const id = idParam(req);
  if (!id) return NextResponse.json(await listPrices());
  const [price] = await db.select().from(prices).where(eq(prices.id, id)).limit(1);
  return price ? NextResponse.json(price) : fail("Ese producto ya no existe.", 404);
}

export async function POST(req: Request) {
  const values = fields(await readBody(req));
  if (!values.name || !values.price) return fail("Faltan el nombre o el precio.");
  const [price] = await db
    .insert(prices)
    .values({
      name: values.name,
      price: values.price,
      currency: values.currency || "MXN",
      description: values.description || null,
      keywords: values.keywords || null,
      productCode: values.productCode || null,
      active: values.active ?? true,
    })
    .returning();
  return ok({ price });
}

export async function PUT(req: Request) {
  const body = await readBody(req);
  const values = defined(fields(body));
  if (!Number(body.id) || Object.keys(values).length === 0) return fail("No hay cambios que guardar.");
  if (values.name === "" || values.price === "") return fail("El nombre y el precio no pueden quedar vacíos.");
  const [price] = await db.update(prices).set(values).where(eq(prices.id, Number(body.id))).returning();
  return price ? ok({ price }) : fail("Ese producto ya no existe.", 404);
}

export async function DELETE(req: Request) {
  const id = idParam(req);
  if (!id) return fail("Falta indicar qué producto eliminar.");
  await db.delete(prices).where(eq(prices.id, id));
  return ok();
}
