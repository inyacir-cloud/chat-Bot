import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ChatsFrame } from "@/components/panel/chats";
import { listChats } from "@/lib/panel-data";

export const metadata: Metadata = { title: "Chats" };

export default async function ChatsLayout({ children }: { children: ReactNode }) {
  return <ChatsFrame initial={await listChats()}>{children}</ChatsFrame>;
}
