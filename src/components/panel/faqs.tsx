"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useSyncedState } from "@/components/hooks";
import { useEditors } from "@/components/panel/editors";
import { SearchBox } from "@/components/panel/search-box";
import { useToast } from "@/components/toast";
import { Button, EmptyState, IconButton, PageHeader, Pill, Switch, buttonClass, cx } from "@/components/ui";
import { WaText } from "@/components/wa-text";
import type { Faq } from "@/db/schema";
import { normalizeText } from "@/lib/bot-engine";
import { api, errorText } from "@/lib/client";
import { isSampleFaq } from "@/lib/sample-data";

export function FaqsView({ faqs }: { faqs: Faq[] }) {
  const [items, setItems] = useSyncedState(faqs);
  const [search, setSearch] = useState("");
  const [seeding, setSeeding] = useState(false);
  const { openFaq } = useEditors();
  const notify = useToast();
  const router = useRouter();

  const query = normalizeText(search);
  const shown = items.filter((faq) =>
    normalizeText(`${faq.question} ${faq.keywords} ${faq.answer}`).includes(query)
  );

  const toggle = async (faq: Faq, active: boolean) => {
    const set = (value: boolean | null) =>
      setItems((list) => list.map((item) => (item.id === faq.id ? { ...item, active: value } : item)));
    set(active);
    try {
      await api("/api/faqs", { method: "PUT", body: { id: faq.id, active } });
    } catch (err) {
      set(faq.active);
      notify(errorText(err), { error: true });
    }
  };

  const restore = async (faq: Faq) => {
    try {
      await api("/api/faqs", { method: "POST", body: faq });
      router.refresh();
    } catch (err) {
      notify(errorText(err), { error: true });
    }
  };

  const remove = async (faq: Faq) => {
    setItems((list) => list.filter((item) => item.id !== faq.id));
    try {
      await api(`/api/faqs?id=${faq.id}`, { method: "DELETE" });
      notify(`Se eliminó “${faq.question}”.`, { action: { label: "Deshacer", run: () => void restore(faq) } });
    } catch (err) {
      notify(errorText(err), { error: true });
    }
    router.refresh();
  };

  const loadSamples = async () => {
    setSeeding(true);
    try {
      await api("/api/seed", { method: "POST", body: { what: "faqs" } });
      router.refresh();
    } catch (err) {
      notify(errorText(err), { error: true });
    } finally {
      setSeeding(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Respuestas"
        action={
          items.length > 0 && (
            <Button onClick={() => openFaq()}>
              <Plus className="size-4.5" aria-hidden="true" />
              <span>
                Nueva<span className="max-sm:sr-only"> respuesta</span>
              </span>
            </Button>
          )
        }
      >
        Cuando un mensaje trae alguna de las palabras clave, el bot manda tu respuesta.{" "}
        {items.length > 0 && (
          <Link href="/ajustes/importar" className="font-semibold text-leaf hover:underline">
            Cargar desde un archivo
          </Link>
        )}
      </PageHeader>

      {items.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="El bot todavía no sabe contestar nada"
            actions={
              <>
                <Button onClick={() => openFaq()}>Escribir la primera</Button>
                <Link href="/ajustes/importar" className={buttonClass({ variant: "secondary" })}>
                  Cargar desde un archivo
                </Link>
                <Button variant="secondary" busy={seeding} onClick={() => void loadSamples()}>
                  Empezar con ejemplos
                </Button>
              </>
            }
          >
            Escribe lo que más te preguntan: el horario, dónde estás, cómo se paga.
          </EmptyState>
        </div>
      ) : (
        <>
          <SearchBox value={search} onChange={setSearch} label="Buscar respuesta" className="mt-6" />
          {shown.length === 0 ? (
            <p className="mt-6 text-soft">Ninguna respuesta coincide con “{search}”.</p>
          ) : (
            <ul className="@container mt-4 divide-y divide-line rounded-2xl bg-paper">
              {shown.map((faq) => (
                <FaqRow
                  key={faq.id}
                  faq={faq}
                  onEdit={() => openFaq(faq)}
                  onToggle={(active) => void toggle(faq, active)}
                  onRemove={() => void remove(faq)}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function FaqRow({
  faq,
  onEdit,
  onToggle,
  onRemove,
}: {
  faq: Faq;
  onEdit: () => void;
  onToggle: (active: boolean) => void;
  onRemove: () => void;
}) {
  const active = faq.active !== false;
  const words = faq.keywords.split(",").map((word) => word.trim()).filter(Boolean);
  const extra = words.length - 6;
  return (
    <li className="grid gap-x-8 gap-y-3 px-5 py-5 @xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] @xl:grid-rows-[auto_1fr]">
      <div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 className="text-[1.0625rem] leading-snug font-semibold">{faq.question}</h2>
          {isSampleFaq(faq) && <Pill>Ejemplo</Pill>}
        </div>
        <ul aria-label="Palabras clave" className="mt-2.5 flex flex-wrap gap-1.5">
          {words.slice(0, 6).map((word) => (
            <li key={word} className="rounded-md bg-canvas px-2 py-0.5 text-[0.9375rem] text-soft">
              {word}
            </li>
          ))}
          {extra > 0 && <li className="px-1 py-0.5 text-[0.9375rem] text-soft">y {extra} más</li>}
        </ul>
      </div>
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Editar la respuesta a “${faq.question}”`}
        className={cx("w-full self-start text-left transition-opacity @xl:col-start-2 @xl:row-span-2 @xl:row-start-1", !active && "opacity-50 grayscale")}
      >
        <span data-side="right" className="bubble block">
          <WaText text={faq.answer} className="line-clamp-5" />
        </span>
      </button>
      <div className="flex items-center gap-1 self-end">
        <Switch label={`Usar “${faq.question}”`} checked={active} onChange={onToggle} />
        <span className="mr-auto ml-1.5 min-w-16 text-[0.9375rem] text-soft @xl:mr-0">{active ? "Activa" : "Apagada"}</span>
        <IconButton label={`Editar “${faq.question}”`} onClick={onEdit}>
          <Pencil className="size-4.5" aria-hidden="true" />
        </IconButton>
        <IconButton label={`Eliminar “${faq.question}”`} onClick={onRemove} className="hover:text-brick">
          <Trash2 className="size-4.5" aria-hidden="true" />
        </IconButton>
      </div>
    </li>
  );
}
