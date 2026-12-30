import { NextResponse } from "next/server";
import { boolField, defined, fail, ok, readBody, textField } from "@/lib/api";
import { deleteChat, listChats, updateContact } from "@/lib/panel-data";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await listChats());
}

/**
 * Pausa o reanuda el bot en un chat, o marca que ya se atendió.
 * Reactivar el bot (paused: false) también quita el pendiente de "te espera".
 */
export async function PATCH(req: Request) {
  const body = await readBody(req);
  const key = textField(body.key, 80);
  const values = defined({
    botPaused: boolField(body.paused),
    needsAttention: boolField(body.attention),
  });
  if (!key || Object.keys(values).length === 0) return fail("No hay cambios que guardar.");
  if (values.botPaused === false) values.needsAttention = false;
  await updateContact(key, values);
  return ok();
}

export async function DELETE(req: Request) {
  const key = new URL(req.url).searchParams.get("key");
  if (!key) return fail("Falta indicar qué chat borrar.");
  await deleteChat(key);
  return ok();
}
