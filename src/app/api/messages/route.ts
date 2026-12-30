import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { getContact, getThread } from "@/lib/panel-data";

export const dynamic = "force-dynamic";

/** Mensajes de un chat. Con `before` se cargan los anteriores a ese mensaje. */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const chat = params.get("chat");
  if (!chat) return fail("Falta indicar el chat.");
  const before = Number(params.get("before"));
  const [thread, contact] = await Promise.all([
    getThread(chat, Number.isInteger(before) && before > 0 ? before : undefined),
    getContact(chat),
  ]);
  return NextResponse.json({
    ...thread,
    name: contact?.name ?? null,
    paused: contact?.botPaused ?? false,
    attention: contact?.needsAttention ?? false,
  });
}
