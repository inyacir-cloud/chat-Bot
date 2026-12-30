// Estado general que el panel consulta cada pocos segundos.
import QRCode from "qrcode";
import { countNeedingAttention, getConfig } from "@/lib/panel-data";
import { getWaState, type WaStatus } from "@/lib/whatsapp";

export type PanelStatus = {
  status: WaStatus;
  phone: string | null;
  qrImage: string | null;
  error: string | null;
  hasSession: boolean;
  paused: boolean;
  botName: string;
  attention: number;
};

export async function getPanelStatus(): Promise<PanelStatus> {
  const [config, attention] = await Promise.all([getConfig(), countNeedingAttention()]);
  const state = getWaState();
  const svg = state.qr
    ? await QRCode.toString(state.qr, { type: "svg", margin: 0, color: { dark: "#10241b", light: "#ffffff" } })
    : null;
  return {
    status: state.status,
    phone: state.phoneNumber,
    qrImage: svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : null,
    error: state.lastError,
    hasSession: state.hasSession,
    paused: config.bot_paused === "1",
    botName: config.bot_name.trim() || "Asistente Virtual",
    attention,
  };
}
