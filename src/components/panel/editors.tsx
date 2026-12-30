"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { Bold, Italic, Plus } from "lucide-react";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/toast";
import { Button, Field, IconButton, WordsInput, cx, inputClass } from "@/components/ui";
import { Bubble, WaText } from "@/components/wa-text";
import type { Faq, Price } from "@/db/schema";
import { productMessage, suggestKeywords } from "@/lib/bot-engine";
import { api, errorText } from "@/lib/client";

type Open =
  | { kind: "faq"; value: Partial<Faq>; after?: () => void }
  | { kind: "price"; value: Partial<Price>; after?: () => void };

type Editors = {
  /** Abre el editor de respuestas: vacío, con una pregunta ya escrita o con una guardada. */
  openFaq: (value?: Partial<Faq>, after?: () => void) => void;
  openPrice: (value?: Partial<Price>, after?: () => void) => void;
  /** Igual, pero busca lo guardado por su id. */
  editFaq: (id: number, after?: () => void) => void;
  editPrice: (id: number, after?: () => void) => void;
};

const EditorsContext = createContext<Editors | null>(null);

export function useEditors(): Editors {
  const value = useContext(EditorsContext);
  if (!value) throw new Error("useEditors se usa dentro de EditorsProvider");
  return value;
}

export function EditorsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const router = useRouter();
  const notify = useToast();

  const editors = useMemo<Editors>(() => {
    const load = async (kind: Open["kind"], url: string, after?: () => void) => {
      try {
        const value = await api<Partial<Faq & Price>>(url);
        setOpen({ kind, value, after } as Open);
      } catch (err) {
        notify(errorText(err), { error: true });
      }
    };
    return {
      openFaq: (value = {}, after) => setOpen({ kind: "faq", value, after }),
      openPrice: (value = {}, after) => setOpen({ kind: "price", value, after }),
      editFaq: (id, after) => void load("faq", `/api/faqs?id=${id}`, after),
      editPrice: (id, after) => void load("price", `/api/prices?id=${id}`, after),
    };
  }, [notify]);

  const close = useCallback(() => setOpen(null), []);
  const saved = (text: string) => {
    open?.after?.();
    setOpen(null);
    router.refresh();
    notify(text);
  };

  return (
    <EditorsContext value={editors}>
      {children}
      {open?.kind === "faq" && <FaqEditor initial={open.value} onClose={close} onSaved={saved} />}
      {open?.kind === "price" && <PriceEditor initial={open.value} onClose={close} onSaved={saved} />}
    </EditorsContext>
  );
}

/* ---------------------------- Piezas comunes ---------------------------- */

function splitWords(words: string | null | undefined): string[] {
  const list = (words ?? "").split(",").map((word) => word.trim()).filter(Boolean);
  return Array.from(new Set(list));
}

function capitalize(text: string): string {
  return text.trim().replace(/\p{L}/u, (letter) => letter.toUpperCase());
}

/** Formulario en el panel lateral. Si hay cambios sin guardar, pregunta antes de cerrar. */
function EditorModal({
  title,
  saveLabel,
  dirty,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  saveLabel: string;
  dirty: boolean;
  /** Devuelve un mensaje de error, o null si se guardó. */
  onSubmit: () => Promise<string | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const problem = await onSubmit();
    setBusy(false);
    if (problem === null) return;
    setError(problem);
    // Lleva a quien escribe al primer campo con problema
    requestAnimationFrame(() =>
      form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus()
    );
  };

  return (
    <Modal
      title={title}
      onClose={() => (dirty && !leaving ? setLeaving(true) : onClose())}
      footer={
        leaving ? (
          <>
            <p className="mr-auto font-medium">¿Salir sin guardar?</p>
            <Button variant="secondary" onClick={() => setLeaving(false)}>
              Seguir editando
            </Button>
            <Button variant="danger" onClick={onClose}>
              Descartar
            </Button>
          </>
        ) : (
          <>
            {error && (
              <p role="alert" className="mr-auto text-[0.9375rem] font-medium text-brick">
                {error}
              </p>
            )}
            <Button variant="secondary" onClick={() => (dirty ? setLeaving(true) : onClose())}>
              Cancelar
            </Button>
            <Button type="submit" form="editor" busy={busy}>
              {saveLabel}
            </Button>
          </>
        )
      }
    >
      <form ref={form} id="editor" onSubmit={submit} noValidate className="space-y-6">
        {children}
      </form>
    </Modal>
  );
}

function Preview({ text, empty }: { text: string; empty: string }) {
  return (
    <div>
      <p className="font-semibold">Así le llega a tu cliente</p>
      <div className="mt-2 rounded-xl bg-wall py-4 pr-4 pl-5">
        <Bubble side="left">
          {text.trim() ? <WaText text={text.trim()} /> : <span className="text-soft">{empty}</span>}
        </Bubble>
      </div>
    </div>
  );
}

/* ------------------------------ Respuestas ------------------------------ */

type EditorProps<T> = { initial: Partial<T>; onClose: () => void; onSaved: (text: string) => void };

function FaqEditor({ initial, onClose, onSaved }: EditorProps<Faq>) {
  const isNew = !initial.id;
  // Al enseñar una pregunta que hizo un cliente, las palabras clave ya vienen sugeridas
  const [start] = useState(() => ({
    question: isNew ? capitalize(initial.question ?? "") : (initial.question ?? ""),
    words: initial.keywords
      ? splitWords(initial.keywords)
      : isNew && initial.question
        ? suggestKeywords(initial.question)
        : [],
    answer: initial.answer ?? "",
    priority: String(initial.priority ?? 0),
  }));
  const [question, setQuestion] = useState(start.question);
  const [words, setWords] = useState(start.words);
  const [answer, setAnswer] = useState(start.answer);
  const [priority, setPriority] = useState(start.priority);
  const [errors, setErrors] = useState<{ question?: string; words?: string; answer?: string }>({});
  const answerRef = useRef<HTMLTextAreaElement>(null);

  const suggestions = suggestKeywords(question).filter((word) => !words.includes(word));
  const dirty =
    question !== start.question ||
    answer !== start.answer ||
    priority !== start.priority ||
    words.join() !== start.words.join();

  const wrapSelection = (mark: string) => {
    const field = answerRef.current;
    if (!field) return;
    const { selectionStart: from, selectionEnd: to } = field;
    const selected = answer.slice(from, to) || "texto";
    setAnswer(answer.slice(0, from) + mark + selected + mark + answer.slice(to));
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(from + 1, from + 1 + selected.length);
    });
  };

  const save = async () => {
    const keywords = words.length > 0 ? words : suggestions;
    const found = {
      question: question.trim() ? undefined : "Escribe la pregunta que hacen tus clientes.",
      words: keywords.length > 0 ? undefined : "Agrega al menos una palabra.",
      answer: answer.trim() ? undefined : "Escribe lo que debe contestar el bot.",
    };
    setErrors(found);
    if (found.question || found.words || found.answer) return "Falta completar algunos campos.";
    try {
      await api("/api/faqs", {
        method: isNew ? "POST" : "PUT",
        body: { id: initial.id, question, answer, keywords: keywords.join(", "), priority: Number(priority) || 0 },
      });
      onSaved(isNew ? "El bot ya sabe contestar esto." : "Se guardaron los cambios.");
      return null;
    } catch (err) {
      return errorText(err);
    }
  };

  return (
    <EditorModal
      title={isNew ? "Nueva respuesta" : "Editar respuesta"}
      saveLabel="Guardar"
      dirty={dirty}
      onSubmit={save}
      onClose={onClose}
    >
      <Field label="¿Qué te preguntan?" error={errors.question}>
        {(field) => (
          <input
            {...field}
            data-autofocus={isNew && !initial.question ? true : undefined}
            value={question}
            maxLength={255}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="¿Tienen estacionamiento?"
            className={cx(inputClass, "h-11")}
          />
        )}
      </Field>

      <Field
        label="Palabras clave"
        hint="Si el mensaje trae alguna, el bot manda esta respuesta. No importan acentos ni plurales."
        error={errors.words}
      >
        {(field) => (
          <>
            <WordsInput {...field} words={words} onChange={setWords} placeholder="Escribe una y presiona Enter" />
            {suggestions.length > 0 && (
              <p className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[0.9375rem] text-soft">Sugeridas:</span>
                {suggestions.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => setWords([...words, word])}
                    className="flex h-8 items-center gap-1 rounded-md border border-line px-2.5 text-[0.9375rem] font-medium text-leaf hover:border-leaf"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    {word}
                  </button>
                ))}
              </p>
            )}
          </>
        )}
      </Field>

      <Field label="¿Qué contesta el bot?" error={errors.answer}>
        {(field) => (
          <div className="relative">
            <textarea
              {...field}
              ref={answerRef}
              data-autofocus={isNew && initial.question ? true : undefined}
              value={answer}
              rows={6}
              maxLength={4000}
              onChange={(event) => setAnswer(event.target.value)}
              placeholder="Sí, tenemos estacionamiento gratis para clientes."
              className={cx(inputClass, "block resize-y pt-2.5 pb-12 leading-normal")}
            />
            <div className="absolute bottom-1.5 left-1.5 flex">
              <IconButton label="Negritas" onClick={() => wrapSelection("*")} className="size-9">
                <Bold className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton label="Cursivas" onClick={() => wrapSelection("_")} className="size-9">
                <Italic className="size-4" aria-hidden="true" />
              </IconButton>
            </div>
          </div>
        )}
      </Field>

      <Preview text={answer} empty="Aquí verás el mensaje mientras lo escribes." />

      <details className="rounded-xl border border-line px-4 py-3">
        <summary className="font-semibold">Más opciones</summary>
        <div className="mt-4 mb-1">
          <Field
            label="Preferencia"
            hint="Si un mensaje coincide igual con dos respuestas, gana la del número más alto."
          >
            {(field) => (
              <input
                {...field}
                type="number"
                min={0}
                max={10}
                value={priority}
                onChange={(event) => setPriority(event.target.value)}
                className={cx(inputClass, "h-11 max-w-24")}
              />
            )}
          </Field>
        </div>
      </details>
    </EditorModal>
  );
}

/* ------------------------------- Precios ------------------------------- */

function PriceEditor({ initial, onClose, onSaved }: EditorProps<Price>) {
  const isNew = !initial.id;
  const [start] = useState(() => ({
    name: initial.name ?? "",
    price: initial.price ?? "",
    currency: initial.currency ?? "MXN",
    description: initial.description ?? "",
    keywords: splitWords(initial.keywords).join(", "),
    productCode: initial.productCode ?? "",
  }));
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState<{ name?: string; price?: string }>({});

  const set = (key: keyof typeof start) => (value: string) => setForm((now) => ({ ...now, [key]: value }));
  const dirty = (Object.keys(start) as (keyof typeof start)[]).some((key) => form[key] !== start[key]);

  const save = async () => {
    const found = {
      name: form.name.trim() ? undefined : "Escribe el nombre del producto o servicio.",
      price: form.price.trim() ? undefined : "Escribe el precio.",
    };
    setErrors(found);
    if (found.name || found.price) return "Falta completar algunos campos.";
    try {
      await api("/api/prices", { method: isNew ? "POST" : "PUT", body: { id: initial.id, ...form } });
      onSaved(isNew ? `Se agregó “${form.name.trim()}”.` : "Se guardaron los cambios.");
      return null;
    } catch (err) {
      return errorText(err);
    }
  };

  return (
    <EditorModal
      title={isNew ? "Nuevo producto" : "Editar producto"}
      saveLabel="Guardar"
      dirty={dirty}
      onSubmit={save}
      onClose={onClose}
    >
      <Field label="Producto o servicio" error={errors.name}>
        {(field) => (
          <input
            {...field}
            data-autofocus={isNew ? true : undefined}
            value={form.name}
            maxLength={255}
            onChange={(event) => set("name")(event.target.value)}
            placeholder="Corte de cabello"
            className={cx(inputClass, "h-11")}
          />
        )}
      </Field>

      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
        <Field label="Precio" error={errors.price}>
          {(field) => (
            <input
              {...field}
              value={form.price}
              maxLength={50}
              onChange={(event) => set("price")(event.target.value)}
              placeholder="250"
              className={cx(inputClass, "h-11 tabular-nums")}
            />
          )}
        </Field>
        <Field label="Moneda">
          {(field) => (
            <select
              {...field}
              value={form.currency}
              onChange={(event) => set("currency")(event.target.value)}
              className={cx(inputClass, "h-11")}
            >
              <option value="MXN">MXN</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          )}
        </Field>
      </div>

      <Field label="Descripción" optional>
        {(field) => (
          <textarea
            {...field}
            value={form.description}
            rows={3}
            maxLength={2000}
            onChange={(event) => set("description")(event.target.value)}
            placeholder="Incluye lavado y peinado."
            className={cx(inputClass, "block resize-y py-2.5 leading-normal")}
          />
        )}
      </Field>

      <Field
        label="Otras formas de pedirlo"
        optional
        hint="Cómo lo llaman tus clientes cuando no usan el nombre exacto."
      >
        {(field) => (
          <WordsInput
            {...field}
            words={splitWords(form.keywords)}
            onChange={(words) => set("keywords")(words.join(", "))}
            placeholder="corte, despunte"
          />
        )}
      </Field>

      <Preview
        text={
          form.name.trim() && form.price.trim()
            ? productMessage({
                name: form.name.trim(),
                description: form.description,
                price: form.price,
                currency: form.currency,
              })
            : ""
        }
        empty="Aquí verás el mensaje al escribir el nombre y el precio."
      />

      <details className="rounded-xl border border-line px-4 py-3">
        <summary className="font-semibold">Más opciones</summary>
        <div className="mt-4 mb-1">
          <Field label="Código" optional hint="Si tus clientes piden por clave o modelo.">
            {(field) => (
              <input
                {...field}
                value={form.productCode}
                maxLength={50}
                onChange={(event) => set("productCode")(event.target.value)}
                className={cx(inputClass, "h-11 max-w-48")}
              />
            )}
          </Field>
        </div>
      </details>
    </EditorModal>
  );
}
