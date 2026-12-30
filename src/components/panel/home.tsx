"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { BotFace } from "@/components/bot-face";
import { usePolling, useSyncedState } from "@/components/hooks";
import { ChatRow } from "@/components/panel/chats";
import { useEditors } from "@/components/panel/editors";
import { describeStatus, useStatus } from "@/components/panel/status";
import { useSince } from "@/components/time";
import { useToast } from "@/components/toast";
import { Button, buttonClass } from "@/components/ui";
import { api, chatHref, errorText } from "@/lib/client";
import { chatTitle, formatPhone } from "@/lib/format";
import type { ChatSummary, Overview, Unanswered } from "@/lib/panel-data";
import type { PanelStatus } from "@/lib/panel-status";

/** Lo que el bot te cuenta al entrar. */
function report(data: PanelStatus, today: Overview["today"]): string {
  switch (data.status) {
    case "connected": {
      if (data.paused) return "Estoy en pausa y no contesto a nadie.";
      if (today.customers === 0) return "Estoy listo. Hoy todavía no te escribe nadie.";
      const people = today.customers === 1 ? "Hoy te escribió 1 cliente" : `Hoy te escribieron ${today.customers.toLocaleString("es-MX")} clientes`;
      if (today.replies === 0) return `${people} y todavía no contesto nada.`;
      return `${people} y mandé ${today.replies === 1 ? "1 respuesta" : `${today.replies.toLocaleString("es-MX")} respuestas`}.`;
    }
    case "qr_ready":
      return "Escanea este código QR y empiezo a contestar.";
    case "linking":
      return "¡Código aceptado! Termino de conectarme y empiezo.";
    case "connecting":
      return data.hasSession ? "Me estoy conectando con WhatsApp." : "Un momento, estoy preparando tu código QR.";
    case "reconnecting":
      return "Se cayó la conexión. Ya la estoy recuperando.";
    case "expired":
      return "El código QR venció. ¿Pedimos otro?";
    case "stopped":
      return "Ya no estoy vinculado a WhatsApp.";
    case "error":
      return "No pude conectarme con WhatsApp.";
    default:
      return "Un momento, estoy preparando tu código QR.";
  }
}

export function HomeView({ initial }: { initial: Overview }) {
  const [overview, setOverview] = useSyncedState(initial);
  const { data, connect, setPaused } = useStatus();
  const { mood } = describeStatus(data);

  const load = async () => {
    const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
    try {
      setOverview(await api<Overview>(`/api/overview?tz=${tz}`));
    } catch {
      // el aviso de "sin conexión" lo muestra el marco del panel
    }
  };
  usePolling(() => void load(), 10_000);

  // Al entrar sin vincular, el código se pide solo
  useEffect(() => {
    if (data.status === "idle") void connect();
  }, [data.status, connect]);

  const needsCode = !data.hasSession && data.status !== "connected";

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
      <div className="flex items-end gap-3 sm:gap-5">
        <BotFace mood={mood} className="size-12 text-pine [--eyes:var(--color-live)] sm:size-[4.5rem]" />
        <div className="mb-3 rounded-2xl rounded-bl-none bg-paper px-5 py-4 sm:px-7 sm:py-5">
          <h1 className="display text-[1.375rem] sm:text-[1.75rem]">{report(data, overview.today)}</h1>
          {data.error && <p className="mt-2 text-soft">{data.error}</p>}
          {data.status === "connected" && (
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
              {data.phone && (
                <p className="text-soft">
                  {data.paused ? "Los mensajes siguen llegando al" : "Contesto desde el"} {formatPhone(data.phone)}
                </p>
              )}
              <Button variant={data.paused ? "primary" : "secondary"} size="sm" onClick={() => void setPaused(!data.paused)}>
                {data.paused ? "Volver a contestar" : "Poner en pausa"}
              </Button>
            </div>
          )}
          {data.status === "error" && data.hasSession && (
            <Button className="mt-4" onClick={() => void connect()}>
              Volver a conectar
            </Button>
          )}
        </div>
      </div>

      {needsCode && <LinkWhatsApp data={data} onConnect={() => void connect()} />}

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:mt-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <YourTurn overview={overview} onChange={load} />
        <section aria-labelledby="ultimos-chats">
          <div className="flex items-baseline justify-between">
            <h2 id="ultimos-chats" className="display text-xl">
              Últimos chats
            </h2>
            {overview.chats.length > 0 && (
              <Link href="/chats" className="font-semibold text-leaf hover:underline">
                Ver todos
              </Link>
            )}
          </div>
          {overview.chats.length === 0 ? (
            <p className="mt-3 text-soft">Aparecerán aquí en cuanto alguien te escriba.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl bg-paper">
              {overview.chats.map((chat) => (
                <li key={chat.key}>
                  <ChatRow chat={chat} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/* ------------------------------ Vincular ------------------------------ */

const STEPS = [
  { title: "Abre WhatsApp en tu teléfono", detail: "Con el número desde el que quieres que conteste el bot." },
  { title: "Entra a Dispositivos vinculados", detail: "En Android está en el menú de tres puntos; en iPhone, en Configuración." },
  { title: "Toca Vincular un dispositivo", detail: "Y apunta la cámara al código." },
];

function LinkWhatsApp({ data, onConnect }: { data: PanelStatus; onConnect: () => void }) {
  return (
    <section
      aria-label="Vincular WhatsApp"
      className="mt-6 grid overflow-hidden rounded-2xl bg-paper md:grid-cols-[minmax(0,1fr)_auto]"
    >
      <div className="order-last px-6 py-7 sm:px-8 md:order-first md:self-center">
        <ol className="space-y-5 md:space-y-7">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span className="display w-6 text-2xl leading-none text-leaf md:text-3xl md:leading-none" aria-hidden="true">
                {i + 1}
              </span>
              <div>
                <p className="font-semibold md:text-lg">{step.title}</p>
                <p className="text-soft">{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-col items-center gap-4 bg-mint px-8 py-8">
        <div className="grid size-68 place-items-center rounded-2xl bg-paper p-5 text-center">
          <CodeArea data={data} onConnect={onConnect} />
        </div>
        <p className="max-w-68 text-center text-[0.9375rem] text-ink/80 md:hidden">
          Si WhatsApp está en este mismo teléfono, abre el panel en una computadora para poder escanearlo.
        </p>
        {data.status === "qr_ready" && (
          <p className="hidden max-w-68 text-center text-[0.9375rem] text-ink/80 md:block">
            El código cambia cada cierto tiempo. Escanea el que veas aquí.
          </p>
        )}
      </div>
    </section>
  );
}

function CodeArea({ data, onConnect }: { data: PanelStatus; onConnect: () => void }) {
  if (data.status === "qr_ready" && data.qrImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={data.qrImage} alt="Código QR para vincular WhatsApp" className="size-full" />
    );
  }
  if (data.status === "linking") {
    return (
      <p className="flex flex-col items-center gap-3 font-semibold">
        <Check className="size-12 text-leaf" aria-hidden="true" />
        Vinculando tu WhatsApp
      </p>
    );
  }
  if (data.status === "expired" || data.status === "stopped" || data.status === "error") {
    return (
      <Button onClick={onConnect}>{data.status === "error" ? "Intentar de nuevo" : "Mostrar código QR"}</Button>
    );
  }
  return (
    <p className="flex flex-col items-center gap-3 text-soft">
      <BotFace mood="busy" className="size-12 text-pine [--eyes:var(--color-live)]" />
      Preparando el código
    </p>
  );
}

/* ---------------------------- Te toca a ti ---------------------------- */

function YourTurn({ overview, onChange }: { overview: Overview; onChange: () => Promise<void> }) {
  const { attention, unanswered, samples } = overview;
  const nothing = attention.length + unanswered.length + samples.prices + samples.faqs === 0;

  return (
    <section aria-labelledby="te-toca">
      <h2 id="te-toca" className="display text-xl">
        Te toca a ti
      </h2>
      {nothing ? (
        <p className="mt-3 text-soft">
          Nada pendiente. Si un cliente pregunta algo que el bot no sabe, o pide hablar con una persona, te aviso aquí.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-sun/60 rounded-2xl bg-sun-soft">
          {attention.map((chat) => (
            <AttentionTask key={chat.key} chat={chat} />
          ))}
          {unanswered.map((item) => (
            <UnansweredTask key={item.ids[0]} item={item} onChange={onChange} />
          ))}
          {samples.prices > 0 && (
            <Task
              title={
                samples.prices === 1 ? "Tienes 1 precio de ejemplo" : `Tienes ${samples.prices} precios de ejemplo`
              }
              detail="Pon los tuyos antes de que el bot se los mande a un cliente."
            >
              <Link href="/ajustes/importar" className={buttonClass({ size: "sm" })}>
                Subir mi lista
              </Link>
              <Link href="/precios" className={buttonClass({ variant: "secondary", size: "sm" })}>
                Revisar precios
              </Link>
            </Task>
          )}
          {samples.faqs > 0 && (
            <Task
              title={
                samples.faqs === 1
                  ? "Tienes 1 respuesta con datos de ejemplo"
                  : `Tienes ${samples.faqs} respuestas con datos de ejemplo`
              }
              detail="Por ejemplo, el horario y la dirección no son los de tu negocio."
            >
              <Link href="/ajustes/importar" className={buttonClass({ size: "sm" })}>
                Cargar mis datos
              </Link>
              <Link href="/respuestas" className={buttonClass({ variant: "secondary", size: "sm" })}>
                Revisar respuestas
              </Link>
            </Task>
          )}
        </ul>
      )}
    </section>
  );
}

function Task({ title, detail, children }: { title: string; detail: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
      <div className="min-w-52 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-ink/75">{detail}</p>
      </div>
      <div className="flex gap-2">{children}</div>
    </li>
  );
}

function AttentionTask({ chat }: { chat: ChatSummary }) {
  const since = useSince(chat.at);
  return (
    <Task
      title={`${chatTitle(chat)} quiere hablar con una persona`}
      detail={`El bot está en pausa en ese chat${since ? `. Último mensaje ${since}` : ""}.`}
    >
      <Link href={chatHref(chat.key)} className={buttonClass({ size: "sm" })}>
        Abrir chat
      </Link>
    </Task>
  );
}

function UnansweredTask({ item, onChange }: { item: Unanswered; onChange: () => Promise<void> }) {
  const { openFaq } = useEditors();
  const notify = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const since = useSince(item.at);

  const ignore = async () => {
    setBusy(true);
    try {
      await api("/api/overview", { method: "POST", body: { dismiss: item.ids } });
      await onChange();
      router.refresh();
    } catch (err) {
      notify(errorText(err), { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Task
      title={`“${item.text.length > 140 ? `${item.text.slice(0, 140)}…` : item.text}”`}
      detail={
        item.times > 1
          ? `Me lo preguntaron ${item.times} veces y no supe qué contestar.`
          : `No supe qué contestar${since ? ` ${since}` : ""}.`
      }
    >
      <Button size="sm" onClick={() => openFaq({ question: item.text })}>
        Enseñar respuesta
      </Button>
      <Button size="sm" variant="secondary" busy={busy} onClick={() => void ignore()}>
        Ignorar
      </Button>
    </Task>
  );
}
