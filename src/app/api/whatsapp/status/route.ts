import { NextResponse } from "next/server";
import { getPanelStatus } from "@/lib/panel-status";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getPanelStatus());
}
