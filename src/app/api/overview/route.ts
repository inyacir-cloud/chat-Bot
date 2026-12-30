import { NextResponse } from "next/server";
import { fail, ok, readBody } from "@/lib/api";
import { dismissUnanswered, getOverview } from "@/lib/panel-data";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const timeZone = new URL(req.url).searchParams.get("tz") ?? undefined;
  return NextResponse.json(await getOverview(timeZone));
}

/** "Ignorar" una pregunta que el bot no supo contestar. */
export async function POST(req: Request) {
  const { dismiss } = await readBody(req);
  const ids = Array.isArray(dismiss) ? dismiss.filter((id): id is number => Number.isInteger(id)) : [];
  if (ids.length === 0) return fail("Falta indicar qué pregunta ignorar.");
  await dismissUnanswered(ids);
  return ok();
}
