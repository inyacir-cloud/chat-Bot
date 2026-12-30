import { fail, ok, readBody, textField } from "@/lib/api";
import { UserError, sendMessage } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** Mensaje escrito desde el panel: a un chat existente (`chat`) o a un número nuevo (`phone`). */
export async function POST(req: Request) {
  const body = await readBody(req);
  const chat = textField(body.chat, 80);
  const phone = textField(body.phone, 40);
  const message = textField(body.message, 4000);
  if (!message) return fail("Escribe el mensaje que quieres enviar.");
  if (!chat && !phone) return fail("Escribe a qué número quieres enviarlo.");

  try {
    const key = await sendMessage(chat ? { chat } : { phone: phone! }, message);
    return ok({ chat: key });
  } catch (err) {
    if (err instanceof UserError) return fail(err.message, 409);
    console.error("[bot] error al enviar:", err);
    return fail("WhatsApp no aceptó el mensaje. Intenta de nuevo.", 502);
  }
}
