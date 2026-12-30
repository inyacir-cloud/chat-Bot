import { NextResponse } from "next/server";
import { CONFIG_KEYS, parseReplyDelay, type BotConfig } from "@/lib/bot-config";
import { fail, ok, readBody, textField } from "@/lib/api";
import { getConfig, saveConfig } from "@/lib/panel-data";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getConfig());
}

export async function POST(req: Request) {
  const body = await readBody(req);
  const values: Partial<BotConfig> = {};
  for (const key of CONFIG_KEYS) {
    const value = textField(body[key]);
    if (value !== undefined) values[key] = value;
  }
  if (Object.keys(values).length === 0) return fail("No hay cambios que guardar.");
  if (values.bot_name === "") return fail("Escribe un nombre para el bot.");
  if (values.reply_delay !== undefined) {
    if (!/^\d{1,2}$/.test(values.reply_delay) || Number(values.reply_delay) > 30) {
      return fail("El tiempo de respuesta debe ser un número entre 0 y 30 segundos.");
    }
    values.reply_delay = String(parseReplyDelay(values.reply_delay));
  }
  await saveConfig(values);
  return ok({ config: await getConfig() });
}
