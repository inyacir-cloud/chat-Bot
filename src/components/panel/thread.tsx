"use client";

import { Fragment, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, SendHorizontal, Trash2 } from "lucide-react";
import { useInBrowser, usePolling } from "@/components/hooks";
import { ConfirmDialog } from "@/components/modal";
import { Avatar } from "@/components/panel/chats";
import { useStatus } from "@/components/panel/status";
import { Time } from "@/components/time";
import { useToast } from "@/components/toast";
import { Button, IconButton, Switch, cx } from "@/components/ui";
import { Bubble, WaText } from "@/components/wa-text";
import { api, errorText } from "@/lib/client";
import { chatTitle, dayLabel, formatPhone } from "@/lib/format";
import type { Thread } from "@/lib/panel-data";

export type ThreadData = Thread & { name: string | null; paused: boolean; attention: boolean };

/** Agrega lo nuevo sin perder los mensajes antiguos que ya se habían cargado. */
function merge(now: ThreadData, fresh: ThreadData): ThreadData {
  const first = fresh.messages[0]?.id ?? Infinity;
  const older = now.messages.filter((message) => message.id < first);
  return {
    ...fresh,
    messages: [...older, ...fresh.messages],
    hasMore: older.length > 0 ? now.hasMore : fresh.hasMore,
  };
}

export function ThreadView({ chatKey, initial }: { chatKey: string; initial: ThreadData }) {
  const [thread, setThread] = useState(initial);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [deleting, setDeleting] = useState<"ask" | "busy" | null>(null);
  const { data: status } = useStatus();
  const inBrowser = useInBrowser();
  const notify = useToast();
  const router = useRouter();

  const url = `/api/messages?chat=${encodeURIComponent(chatKey)}`;
  const title = chatTitle({ key: chatKey, name: thread.name });
  const isPhone = !chatKey.includes("@");

  const load = async () => {
    try {
      const fresh = await api<ThreadData>(url);
      setThread((now) => merge(now, fresh));
    } catch {
      // el aviso de "sin conexión" lo muestra el marco del panel
    }
  };
  usePolling(() => void load(), 4000);

  const loadOlder = async () => {
    setLoadingOlder(true);
    try {
      const older = await api<ThreadData>(`${url}&before=${thread.messages[0].id}`);
      setThread((now) => ({ ...now, messages: [...older.messages, ...now.messages], hasMore: older.hasMore }));
    } catch (err) {
      notify(errorText(err), { error: true });
    } finally {
      setLoadingOlder(false);
    }
  };

  const update = async (change: { paused?: boolean; attention?: boolean }) => {
    const before = thread;
    setThread((now) => ({ ...now, ...change }));
    try {
      await api("/api/chats", { method: "PATCH", body: { key: chatKey, ...change } });
      router.refresh();
    } catch (err) {
      setThread(before);
      notify(errorText(err), { error: true });
    }
  };

  const remove = async () => {
    setDeleting("busy");
    try {
      await api(`/api/chats?key=${encodeURIComponent(chatKey)}`, { method: "DELETE" });
      router.push("/chats");
      router.refresh();
      notify("Se borró el historial de este chat.");
    } catch (err) {
      setDeleting(null);
      notify(errorText(err), { error: true });
    }
  };

  return (
    <>
      <header className="flex items-center gap-2 border-b border-line bg-paper py-2.5 pr-2 pl-2 lg:pl-5">
        <Link
          href="/chats"
          aria-label="Volver a los chats"
          className="grid size-11 place-items-center rounded-lg lg:hidden"
        >
          <ArrowLeft className="size-5.5" aria-hidden="true" />
        </Link>
        <Avatar name={thread.name} />
        <div className="ml-1 min-w-0 flex-1">
          <h2 className="truncate leading-tight font-semibold">{title}</h2>
          {thread.name && isPhone && <p className="text-[0.9375rem] text-soft">{formatPhone(chatKey)}</p>}
        </div>
        <IconButton label="Borrar historial" onClick={() => setDeleting("ask")}>
          <Trash2 className="size-5" aria-hidden="true" />
        </IconButton>
      </header>

      {thread.attention ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-sun-soft px-4 py-2.5 lg:px-5">
          <p className="min-w-48 flex-1 font-medium">
            Pidió hablar con una persona. El bot está en pausa solo en este chat: contéstale por aquí o desde tu
            teléfono y, cuando termines, vuelve a activar el bot.
          </p>
          <Button size="sm" onClick={() => void update({ paused: false, attention: false })}>
            Activar el bot en este chat
          </Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-4 border-b border-line bg-paper px-4 py-2.5 lg:px-5">
          <p className={thread.paused ? "font-medium" : "text-soft"}>
            {thread.paused ? "Bot en pausa en este chat: contestas tú" : "En este chat contesta el bot"}
          </p>
          <Switch
            label="El bot contesta en este chat"
            checked={!thread.paused}
            onChange={(on) => void update({ paused: !on })}
          />
        </div>
      )}

      {/* al revés para que el scroll se quede siempre en el último mensaje */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto bg-wall px-4 py-5 lg:px-8">
        <div className="space-y-2">
          {thread.hasMore && (
            <p className="pb-3 text-center">
              <Button size="sm" variant="secondary" busy={loadingOlder} onClick={() => void loadOlder()}>
                Ver mensajes anteriores
              </Button>
            </p>
          )}
          {thread.messages.length === 0 && <p className="text-center text-soft">No hay mensajes en este chat.</p>}
          {thread.messages.map((message, i) => {
            const day = inBrowser ? dayLabel(new Date(message.at)) : null;
            const previous = thread.messages[i - 1];
            const newDay = day && (!previous || dayLabel(new Date(previous.at)) !== day);
            const newAuthor = !previous || previous.fromMe !== message.fromMe || previous.isBot !== message.isBot;
            return (
              <Fragment key={message.id}>
                {newDay && (
                  <p className="py-2 text-center">
                    <span className="rounded-lg bg-paper px-3 py-1 text-[0.8125rem] text-soft first-letter:uppercase">
                      {day}
                    </span>
                  </p>
                )}
                <Bubble side={message.fromMe ? "right" : "left"} className={cx(newAuthor && !newDay && "mt-4")}>
                  <WaText text={message.body} />
                  <span className="mt-1 flex justify-end gap-1.5 text-[0.8125rem] text-ink/70">
                    {message.repeats > 1 && <span className="mr-auto pr-3 font-semibold">Se envió {message.repeats} veces</span>}
                    {message.fromMe && <span>{message.isBot ? "Bot" : "Tú"}</span>}
                    <Time value={message.at} clock />
                  </span>
                </Bubble>
              </Fragment>
            );
          })}
        </div>
      </div>

      {status.status === "connected" ? (
        <Composer chatKey={chatKey} onSent={load} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:px-5">
          <p className="text-soft">Para contestar desde aquí, WhatsApp debe estar vinculado.</p>
          <Link href="/" className="font-semibold text-leaf hover:underline">
            Ir a vincular
          </Link>
        </div>
      )}

      {deleting && (
        <ConfirmDialog
          title="¿Borrar el historial?"
          confirmLabel="Borrar historial"
          busy={deleting === "busy"}
          onConfirm={() => void remove()}
          onClose={() => setDeleting(null)}
        >
          Se borran los mensajes de {title} que guarda este panel. En WhatsApp no se borra nada.
        </ConfirmDialog>
      )}
    </>
  );
}

function Composer({ chatKey, onSent }: { chatKey: string; onSent: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const notify = useToast();

  const send = async () => {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    try {
      await api("/api/whatsapp/send", { method: "POST", body: { chat: chatKey, message } });
      setText("");
      await onSent();
    } catch (err) {
      notify(errorText(err), { error: true });
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // En computadora Enter envía; en el teléfono hace un salto de línea, como en WhatsApp
    const hasKeyboard = window.matchMedia("(pointer: fine)").matches;
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && hasKeyboard) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void send();
      }}
      className="flex items-end gap-2 border-t border-line bg-paper p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <textarea
        value={text}
        rows={1}
        maxLength={4000}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        aria-label="Escribir mensaje"
        placeholder="Escribe un mensaje"
        className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-3xl bg-canvas px-4 py-2.5 text-base placeholder:text-soft focus:outline-2 focus:-outline-offset-1 focus:outline-leaf"
      />
      <button
        type="submit"
        aria-label="Enviar"
        aria-busy={busy || undefined}
        disabled={busy || !text.trim()}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-leaf text-white transition-colors hover:bg-leaf-dark disabled:bg-edge"
      >
        <SendHorizontal className="size-5" aria-hidden="true" />
      </button>
    </form>
  );
}
