import { ThreadView } from "@/components/panel/thread";
import { getContact, getThread } from "@/lib/panel-data";

export default async function ChatPage({ params }: { params: Promise<{ chat: string }> }) {
  const key = decodeURIComponent((await params).chat);
  const [thread, contact] = await Promise.all([getThread(key), getContact(key)]);
  return (
    <ThreadView
      key={key}
      chatKey={key}
      initial={{
        ...thread,
        name: contact?.name ?? null,
        paused: contact?.botPaused ?? false,
        attention: contact?.needsAttention ?? false,
      }}
    />
  );
}
