import { fail, ok, readBody, textField } from "@/lib/api";
import { replyFor } from "@/lib/panel-data";

export const dynamic = "force-dynamic";

/** Prueba del bot desde el panel. No envía ni guarda nada. */
export async function POST(req: Request) {
  const body = await readBody(req);
  const text = textField(body.text, 2000);
  if (!text) return fail("Escribe un mensaje para probar.");
  return ok({ reply: await replyFor(text, textField(body.previous)) });
}
