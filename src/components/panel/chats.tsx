"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSelectedLayoutSegment } from "next/navigation";
import { Search, SquarePen, User } from "lucide-react";
import { usePolling, useSyncedState } from "@/components/hooks";
import { Modal } from "@/components/modal";
import { useStatus } from "@/components/panel/status";
import { Time } from "@/components/time";
import { Button, Field, IconButton, Pill, buttonClass, cx, inputClass } from "@/components/ui";
import { plainText } from "@/components/wa-text";
import { normalizeText } from "@/lib/bot-engine";
import { api, chatHref, errorText } from "@/lib/client";
import { chatTitle } from "@/lib/format";
import type { ChatSummary } from "@/lib/panel-data";

export function Avatar({ name }: { name: string | null }) {
  const letters = (name ?? "")
    .split(/\s+/)
    .map((word) => word.match(/\p{L}/u)?.[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="grid size-11 shrink-0 place-items-center rounded-full bg-pine/10 font-semibold text-pine"
    >
      {letters || <User className="size-5" />}
    </span>
  );
}

export function ChatRow({ chat, active }: { chat: ChatSummary; active?: boolean }) {
  const author = !chat.lastFromMe ? "" : chat.lastIsBot ? "Bot: " : "Tú: ";
  return (
    <Link
      href={chatHref(chat.key)}
      aria-current={active ? "page" : undefined}
      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-canvas aria-[current=page]:bg-mint/60"
    >
      <Avatar name={chat.name} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-3">
          <span className="truncate font-semibold">{chatTitle(chat)}</span>
          <Time value={chat.at} className="ml-auto shrink-0 text-[0.9375rem] text-soft" />
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-soft">
            {author}
            {plainText(chat.lastBody)}
          </span>
          {chat.attention ? (
            <Pill>Te espera</Pill>
          ) : (
            chat.paused && <span className="shrink-0 text-[0.9375rem] text-soft">Contestas tú</span>
          )}
        </span>
      </span>
    </Link>
  );
}

/** Lista de chats a la izquierda y el chat abierto a la derecha. En el teléfono, uno a la vez. */
export function ChatsFrame({ initial, children }: { initial: ChatSummary[]; children: ReactNode }) {
  const [chats, setChats] = useSyncedState(initial);
  const [search, setSearch] = useState("");
  const [writing, setWriting] = useState(false);
  const segment = useSelectedLayoutSegment();
  const open = segment ? decodeURIComponent(segment) : null;

  usePolling(async () => {
    try {
      setChats(await api<ChatSummary[]>("/api/chats"));
    } catch {
      // el aviso de "sin conexión" lo muestra el marco del panel
    }
  }, 5000);

  const query = normalizeText(search);
  const digits = search.replace(/\D/g, "");
  const shown = chats.filter(
    (chat) =>
      !query ||
      normalizeText(chatTitle(chat)).includes(query) ||
      (digits.length > 2 && chat.key.includes(digits))
  );

  return (
    <div className="flex h-full min-h-0">
      <section
        aria-label="Lista de chats"
        className={cx(
          "min-h-0 w-full flex-col border-line bg-paper lg:flex lg:w-[23rem] lg:shrink-0 lg:border-r",
          open ? "hidden" : "flex"
        )}
      >
        <header className="px-4 pt-5 pb-3">
          <div className="flex items-center justify-between">
            <h1 className="display text-[1.75rem]">Chats</h1>
            <IconButton label="Escribir a un número" onClick={() => setWriting(true)}>
              <SquarePen className="size-5" aria-hidden="true" />
            </IconButton>
          </div>
          {chats.length > 0 && (
            <label className="relative mt-3 block">
              <span className="sr-only">Buscar chat</span>
              <Search className="pointer-events-none absolute top-3 left-3 size-5 text-soft" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nombre o número"
                className="h-11 w-full rounded-full bg-canvas pr-4 pl-10.5 text-base placeholder:text-soft focus:outline-2 focus:-outline-offset-1 focus:outline-leaf"
              />
            </label>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {chats.length === 0 ? (
            <p className="px-4 py-3 text-soft">Todavía no hay chats. Aparecerán aquí en cuanto alguien te escriba.</p>
          ) : shown.length === 0 ? (
            <p className="px-4 py-3 text-soft">Ningún chat coincide con “{search}”.</p>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {shown.map((chat) => (
                <li key={chat.key}>
                  <ChatRow chat={chat} active={chat.key === open} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      <div className={cx("min-h-0 min-w-0 flex-1 flex-col lg:flex", open ? "flex" : "hidden")}>{children}</div>
      {writing && <NewMessage onClose={() => setWriting(false)} />}
    </div>
  );
}

function NewMessage({ onClose }: { onClose: () => void }) {
  const { data } = useStatus();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const linked = data.status === "connected";

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { chat } = await api<{ chat: string }>("/api/whatsapp/send", { method: "POST", body: { phone, message } });
      onClose();
      router.push(chatHref(chat));
      router.refresh();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  if (!linked) {
    return (
      <Modal
        title="Escribir a un número"
        variant="center"
        onClose={onClose}
        footer={
          <Link href="/" className={buttonClass()}>
            Vincular WhatsApp
          </Link>
        }
      >
        <p className="text-soft">Primero vincula tu WhatsApp. Sin eso, los mensajes no se pueden enviar.</p>
      </Modal>
    );
  }

  return (
    <Modal
      title="Escribir a un número"
      variant="center"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="nuevo-mensaje" busy={busy} disabled={!phone.trim() || !message.trim()}>
            Enviar
          </Button>
        </>
      }
    >
      <form id="nuevo-mensaje" onSubmit={send} className="space-y-5">
        <Field
          label="Número"
          hint="10 dígitos si es de México. Si es de otro país, empieza con su lada."
          error={error ?? undefined}
        >
          {(field) => (
            <input
              {...field}
              data-autofocus
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="55 1234 5678"
              className={cx(inputClass, "h-11")}
            />
          )}
        </Field>
        <Field label="Mensaje">
          {(field) => (
            <textarea
              {...field}
              value={message}
              rows={4}
              maxLength={4000}
              onChange={(event) => setMessage(event.target.value)}
              className={cx(inputClass, "block resize-y py-2.5 leading-normal")}
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}
