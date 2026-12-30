import { NextResponse } from "next/server";
import { getPanelStatus } from "@/lib/panel-status";
import { connectToWhatsApp } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

export async function POST() {
  // El código QR llega después; el panel lo recoge al consultar el estado
  await Promise.race([connectToWhatsApp(), new Promise((resolve) => setTimeout(resolve, 1500))]);
  return NextResponse.json(await getPanelStatus());
}
