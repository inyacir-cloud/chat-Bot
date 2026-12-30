import { NextResponse } from "next/server";
import { getPanelStatus } from "@/lib/panel-status";
import { logoutWhatsApp } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

export async function POST() {
  await logoutWhatsApp();
  return NextResponse.json(await getPanelStatus());
}
