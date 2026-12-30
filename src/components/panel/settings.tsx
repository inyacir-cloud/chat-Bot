"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Upload } from "lucide-react";
import { canGoBackInApp, useSyncedState } from "@/components/hooks";
import { ConfirmDialog } from "@/components/modal";
import { useStatus } from "@/components/panel/status";
import { useToast } from "@/components/toast";
import { Button, Field, PageHeader, buttonClass, cx, inputClass } from "@/components/ui";
import { REPLY_DELAY_MAX, type BotConfig } from "@/lib/bot-config";
import { api, errorText } from "@/lib/client";
import { formatPhone } from "@/lib/format";

type Form = Pick<BotConfig, "bot_name" | "welcome_message" | "human_reply" | "default_reply" | "reply_delay">;

const MESSAGES: { key: keyof Form; label: string; hint: string }[] = [
  {
    key: "default_reply",
    label: "Cuando no sabe qué contestar",
    hint: "La pregunta también aparece en Inicio para que le enseñes la respuesta. Si lo dejas vacío, el bot no contesta.",
  },
  {
    key: "human_reply",
    label: "Cuando piden hablar con una persona",
    hint: "Se manda si escriben “asesor” o algo parecido. El bot se pausa solo en ese chat hasta que lo reactives; los demás chats siguen normales.",
  },
  {
    key: "welcome_message",
    label: "Cuando solo saludan",
    hint: "Se usa si no tienes una respuesta para saludos en la sección Respuestas.",
  },
];

export function SettingsView({ config }: { config: Form }) {
  const [saved, setSaved] = useSyncedState(config);
  const [form, setForm] = useSyncedState(config);
  const [busy, setBusy] = useState(false);
  const { refresh } = useStatus();
  const notify = useToast();
  const router = useRouter();

  const dirty = (Object.keys(saved) as (keyof Form)[]).some((key) => form[key] !== saved[key]);
  const nameError = form.bot_name.trim() ? undefined : "Escribe un nombre para el bot.";
  const delayError =
    /^\d{1,2}$/.test(form.reply_delay.trim()) && Number(form.reply_delay) <= REPLY_DELAY_MAX
      ? undefined
      : `Escribe un número de 0 a ${REPLY_DELAY_MAX}.`;

  // "Volver" regresa a la pantalla desde la que se abrió Ajustes; sin historial, a Inicio.
  const goBack = () => {
    if (canGoBackInApp()) router.back();
    else router.push("/");
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (nameError || delayError) return;
    setBusy(true);
    try {
      await api("/api/config", { method: "POST", body: form });
      setSaved(form);
      notify("Se guardaron los cambios.");
      void refresh();
      router.refresh();
    } catch (err) {
      notify(errorText(err), { error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="mx-auto flex min-h-full w-full max-w-4xl flex-col">
      <div className="flex-1 px-4 py-6 sm:px-8 sm:py-9">
        <PageHeader
          title="Ajustes"
          back={
            <Button variant="quiet" size="sm" className="-ml-3" onClick={goBack}>
              <ArrowLeft className="size-4.5" aria-hidden="true" />
              Volver
            </Button>
          }
        />

        <Group title="Información de tu negocio" description="Precios y respuestas desde un texto, una foto o un PDF.">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <p className="min-w-52 flex-1">
              El bot lee tu lista de precios, menú o folleto y te propone qué guardar, en vez de escribirlo uno por
              uno. Nada cambia hasta que lo revises.
            </p>
            <Link href="/ajustes/importar" className={buttonClass()}>
              <Upload className="size-4.5" aria-hidden="true" />
              Cargar información
            </Link>
          </div>
        </Group>

        <Group title="Mensajes del bot" description="Lo que manda cuando el mensaje no es una pregunta que ya le enseñaste.">
          {MESSAGES.map(({ key, label, hint }) => (
            <Field key={key} label={label} hint={hint}>
              {(field) => (
                <textarea
                  {...field}
                  value={form[key]}
                  rows={4}
                  maxLength={4000}
                  onChange={(event) => setForm((now) => ({ ...now, [key]: event.target.value }))}
                  className={cx(inputClass, "field-sizing-content block min-h-28 resize-y py-2.5 leading-normal")}
                />
              )}
            </Field>
          ))}
        </Group>

        <Group
          title="Tiempo de respuesta"
          description="Cuánto espera el bot antes de contestar. Mientras tanto, el cliente ve “escribiendo…” en WhatsApp, como si le contestara una persona."
        >
          <ReplyDelayField value={form.reply_delay} error={delayError} onChange={(reply_delay) => setForm((now) => ({ ...now, reply_delay }))} />
        </Group>

        <Group title="Nombre del bot" description="Solo se ve en este panel. Tus clientes ven el nombre de tu cuenta de WhatsApp.">
          <Field label="Nombre" error={nameError}>
            {(field) => (
              <input
                {...field}
                value={form.bot_name}
                maxLength={60}
                onChange={(event) => setForm((now) => ({ ...now, bot_name: event.target.value }))}
                className={cx(inputClass, "h-11 max-w-sm")}
              />
            )}
          </Field>
        </Group>

        <Group title="WhatsApp" description="El número desde el que contesta el bot.">
          <Connection />
        </Group>
      </div>

      {dirty && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-paper px-4 py-3 sm:px-8">
          <p className="mr-auto font-medium">Tienes cambios sin guardar</p>
          <Button variant="secondary" onClick={() => setForm(saved)}>
            Descartar
          </Button>
          <Button type="submit" busy={busy}>
            Guardar cambios
          </Button>
        </div>
      )}
    </form>
  );
}

const DELAY_CHOICES = [
  { seconds: 0, label: "Al instante" },
  { seconds: 3, label: "3 s" },
  { seconds: 5, label: "5 s" },
  { seconds: 10, label: "10 s" },
];

function describeDelay(seconds: number): string {
  if (seconds === 0) return "Contesta en cuanto recibe el mensaje, sin mostrar “escribiendo…”.";
  if (seconds === 1) return "El cliente ve “escribiendo…” durante 1 segundo y luego llega la respuesta.";
  return `El cliente ve “escribiendo…” durante ${seconds} segundos y luego llega la respuesta.`;
}

function ReplyDelayField({
  value,
  error,
  onChange,
}: {
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  // "03" y "3" son lo mismo: el botón se marca si el número coincide
  const seconds = /^\d{1,2}$/.test(value.trim()) ? Number(value) : NaN;
  const isPreset = DELAY_CHOICES.some((choice) => choice.seconds === seconds);
  return (
    <Field label="Esperar antes de contestar" error={error}>
      {(field) => (
        <div>
          <div role="group" aria-label="Opciones rápidas" className="flex flex-wrap gap-2">
            {DELAY_CHOICES.map((choice) => {
              const active = choice.seconds === seconds;
              return (
                <button
                  key={choice.seconds}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange(String(choice.seconds))}
                  className={cx(
                    "h-11 rounded-lg border px-4 font-semibold transition-colors lg:h-10",
                    active ? "border-leaf bg-mint text-pine" : "border-line bg-paper hover:border-edge"
                  )}
                >
                  {choice.label}
                </button>
              );
            })}
            <label className="flex shrink-0 items-center gap-2">
              <span className={cx("font-semibold", !isPreset && !error && "text-pine")}>Otro:</span>
              <input
                {...field}
                type="text"
                inputMode="numeric"
                value={value}
                maxLength={2}
                onChange={(event) => onChange(event.target.value.replace(/\D/g, ""))}
                className={cx(inputClass.replace("w-full ", ""), "h-11 w-16 shrink-0 text-center tabular-nums lg:h-10")}
              />
              <span className="text-soft">segundos</span>
            </label>
          </div>
          {!error && <p className="mt-3 text-[0.9375rem] text-soft">{describeDelay(seconds)}</p>}
        </div>
      )}
    </Field>
  );
}

function Group({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="mt-8 grid gap-x-10 gap-y-5 border-t border-line pt-7 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
      <div>
        <h2 className="display text-lg">{title}</h2>
        <p className="mt-1 text-[0.9375rem] text-soft">{description}</p>
      </div>
      <div className="space-y-7">{children}</div>
    </section>
  );
}

function Connection() {
  const { data, disconnect } = useStatus();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!data.hasSession && data.status !== "connected") {
    return (
      <div className="flex flex-wrap items-center gap-4">
        <p className="flex-1">Todavía no hay un número vinculado.</p>
        <Link href="/" className={buttonClass()}>
          Vincular WhatsApp
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <p className="flex-1 text-lg font-semibold tabular-nums">
        {data.phone ? formatPhone(data.phone) : "Conectando con WhatsApp…"}
      </p>
      <Button variant="secondary" onClick={() => setAsking(true)}>
        Desvincular
      </Button>
      {asking && (
        <ConfirmDialog
          title="¿Desvincular WhatsApp?"
          confirmLabel="Desvincular"
          busy={busy}
          onClose={() => setAsking(false)}
          onConfirm={async () => {
            setBusy(true);
            await disconnect();
            setBusy(false);
            setAsking(false);
          }}
        >
          El bot deja de contestar. Para volver a usarlo tendrás que escanear el código QR otra vez. Si solo quieres que
          descanse un rato, ponlo en pausa desde Inicio.
        </ConfirmDialog>
      )}
    </div>
  );
}
