import type { Metadata } from "next";
import { SettingsView } from "@/components/panel/settings";
import { getConfig } from "@/lib/panel-data";

export const metadata: Metadata = { title: "Ajustes" };

export default async function SettingsPage() {
  const { bot_name, welcome_message, human_reply, default_reply, reply_delay } = await getConfig();
  return <SettingsView config={{ bot_name, welcome_message, human_reply, default_reply, reply_delay }} />;
}
