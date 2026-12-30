"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, FileText, ImageIcon, Upload, X } from "lucide-react";
import { BotFace } from "@/components/bot-face";
import { canGoBackInApp } from "@/components/hooks";
import { useToast } from "@/components/toast";
import { Button, Field, IconButton, PageHeader, WordsInput, buttonClass, cx, inputClass } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import { formatPrice } from "@/lib/format";
import type { FaqProposal, PriceProposal, Proposal } from "@/lib/importer/compare";

type ReadResponse = {
  text: string;
  source: { kind: "text" | "pdf" | "image"; usedOcr: boolean };
  proposal: Proposal;
  unused: string[];
};
type Counts = {
  addedPrices: number;
  updatedPrices: number;
  addedFaqs: number;
  updatedFaqs: number;
  removedSamples: number;
};
/** `details`: el archivo traía una descripción, así que se muestra para poder corregirla. */
type PriceRow = PriceProposal & { checked: boolean; details: boolean };
type FaqRow = FaqProposal & { checked: boolean };

const MAX_UPLOAD = 10 * 1024 * 1024;
const EXAMPLE = `Corte de cabello $150
Tinte completo $450
Horario: lunes a sábado de 10 a 8
Dirección: Av. Juárez 123, Centro
¿Aceptan tarjeta? Sí, todas las tarjetas.`;

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
/** "7 precios, 2 respuestas y 4 cambios" */
const list = (parts: (string | false)[]) =>
  new Intl.ListFormat("es", { style: "long", type: "conjunction" }).format(parts.filter((part) => part !== false));

/** Las fotos de celular pesan mucho: se achican en el navegador antes de subirlas. */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 900_000) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    return blob && blob.size < file.size ? new File([blob], "foto.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file; // si el navegador no puede, se sube tal cual
  }
}

async function readInformation(text: string, file: File | null): Promise<ReadResponse> {
  const form = new FormData();
  if (text.trim()) form.append("text", text);
  if (file) {
    const upload = await shrinkImage(file);
    if (upload.size > MAX_UPLOAD) {
      throw new Error("El archivo pesa más de 10 MB. Sube uno más ligero o una foto de la página que necesitas.");
    }
    form.append("file", upload, upload.name);
  }
  let res: Response;
  try {
    res = await fetch("/api/import/read", { method: "POST", body: form });
  } catch {
    throw new Error("No hay conexión con el panel. Revisa tu internet e intenta de nuevo.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw new Error(data?.error ?? "No se pudo leer la información. Intenta de nuevo.");
  return data as ReadResponse;
}

export function ImportView() {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<"input" | "reading" | "review" | "done">("input");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReadResponse | null>(null);
  const [priceRows, setPriceRows] = useState<PriceRow[]>([]);
  const [faqRows, setFaqRows] = useState<FaqRow[]>([]);
  const [removeSamples, setRemoveSamples] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Counts | null>(null);
  const router = useRouter();
  const notify = useToast();

  const goBack = () => {
    if (canGoBackInApp()) router.back();
    else router.push("/ajustes");
  };

  const startOver = (keepText = "") => {
    setText(keepText);
    setFile(null);
    setError(null);
    setResult(null);
    setSaved(null);
    setStep("input");
  };

  const read = async () => {
    setStep("reading");
    setError(null);
    try {
      const data = await readInformation(text, file);
      const { prices, faqs, unchanged } = data.proposal;
      if (prices.length + faqs.length === 0) {
        // Deja el texto leído a la mano para corregirlo y volver a intentar
        if (file) {
          setText(data.text);
          setFile(null);
        }
        setError(
          unchanged.prices + unchanged.faqs > 0
            ? "Todo lo que se leyó ya estaba guardado igual. No hay nada nuevo que agregar."
            : "No se encontraron precios ni respuestas. Escribe cada producto en un renglón con su precio (Corte de cabello $150) y cada dato con su nombre y dos puntos (Horario: lunes a viernes de 9 a 6)."
        );
        setStep("input");
        return;
      }
      setResult(data);
      setPriceRows(prices.map((row) => ({ ...row, checked: true, details: Boolean(row.description) })));
      // Lo que reemplazaría una respuesta escrita por ti queda sin marcar: tú decides
      setFaqRows(faqs.map((row) => ({ ...row, checked: !row.existing || row.existing.sample })));
      setRemoveSamples(true);
      setStep("review");
    } catch (err) {
      setError(errorText(err));
      setStep("input");
    }
  };

  const chosenPrices = priceRows.filter((row) => row.checked);
  const chosenFaqs = faqRows.filter((row) => row.checked);
  const samplesToRemove = removeSamples && chosenPrices.length > 0 ? (result?.proposal.samplePrices ?? 0) : 0;

  const save = async () => {
    setSaving(true);
    try {
      const counts = await api<Counts>("/api/import/apply", {
        method: "POST",
        body: {
          prices: chosenPrices.map(({ existing, checked: _checked, details: _details, ...row }) => ({
            ...row,
            existingId: existing?.id,
          })),
          faqs: chosenFaqs.map(({ existing, checked: _checked, topic: _topic, ...row }) => ({
            ...row,
            existingId: existing?.id,
          })),
          removeSamplePrices: samplesToRemove > 0,
        },
      });
      setSaved(counts);
      setStep("done");
      router.refresh();
    } catch (err) {
      notify(errorText(err), { error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col">
      <div className="flex-1 px-4 py-6 sm:px-8 sm:py-9">
        <PageHeader
          title="Cargar información"
          back={
            <Button variant="quiet" size="sm" className="-ml-3" onClick={goBack}>
              <ArrowLeft className="size-4.5" aria-hidden="true" />
              Volver
            </Button>
          }
        >
          Pega un texto o sube una foto o un PDF con tus precios y los datos de tu negocio. El bot lo lee y te propone
          precios y respuestas. Nada se guarda hasta que lo revises.
        </PageHeader>

        {(step === "input" || step === "reading") && (
          <InputStep
            text={text}
            file={file}
            reading={step === "reading"}
            error={error}
            onText={setText}
            onFile={(next, problem) => {
              setFile(next);
              setError(problem ?? null);
            }}
            onRead={() => void read()}
          />
        )}

        {step === "review" && result && (
          <ReviewStep
            result={result}
            priceRows={priceRows}
            faqRows={faqRows}
            removeSamples={removeSamples}
            onPrices={setPriceRows}
            onFaqs={setFaqRows}
            onRemoveSamples={setRemoveSamples}
            onFixText={() => startOver(result.text)}
          />
        )}

        {step === "done" && saved && <DoneStep counts={saved} onAgain={() => startOver()} />}
      </div>

      {step === "review" && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-paper px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
          <p className="mr-auto font-medium">
            {chosenPrices.length + chosenFaqs.length === 0
              ? "No hay nada marcado"
              : `Se guardarán ${list([
                  chosenPrices.length > 0 && plural(chosenPrices.length, "precio", "precios"),
                  chosenFaqs.length > 0 && plural(chosenFaqs.length, "respuesta", "respuestas"),
                ])}`}
          </p>
          <Button variant="secondary" onClick={() => startOver()}>
            Empezar de nuevo
          </Button>
          <Button busy={saving} disabled={chosenPrices.length + chosenFaqs.length === 0} onClick={() => void save()}>
            Guardar
          </Button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ 1. Cargar ------------------------------ */

function fileProblem(file: File): string | null {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf && !file.type.startsWith("image/")) {
    return "Ese tipo de archivo no se puede leer. Sube una imagen (JPG o PNG) o un PDF.";
  }
  if (isPdf && file.size > MAX_UPLOAD) {
    return "El PDF pesa más de 10 MB. Sube uno más ligero o una foto de la página que necesitas.";
  }
  return null;
}

const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function InputStep({
  text,
  file,
  reading,
  error,
  onText,
  onFile,
  onRead,
}: {
  text: string;
  file: File | null;
  reading: boolean;
  error: string | null;
  onText: (text: string) => void;
  onFile: (file: File | null, problem?: string | null) => void;
  onRead: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const isImage = file?.type.startsWith("image/");

  const pick = (next: File | undefined) => {
    if (!next) return;
    const problem = fileProblem(next);
    onFile(problem ? null : next, problem);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!reading) pick(event.dataTransfer.files[0]);
  };

  return (
    <section className="mt-6 rounded-2xl bg-paper p-5 sm:p-6">
      <Field
        label="Escribe o pega la información"
        hint="Un producto por renglón con su precio. Para los datos del negocio, el nombre del dato y dos puntos."
      >
        {(field) => (
          <textarea
            {...field}
            value={text}
            rows={7}
            maxLength={60000}
            disabled={reading}
            onChange={(event) => onText(event.target.value)}
            placeholder={EXAMPLE}
            className={cx(inputClass, "block resize-y py-2.5 leading-normal")}
          />
        )}
      </Field>

      <div className="mt-6">
        <p className="font-semibold">O sube un archivo</p>
        <p className="mt-0.5 text-[0.9375rem] text-soft">
          Una foto o un PDF de tu lista de precios, menú o folleto. Hasta 10 MB.
        </p>
        <input
          ref={input}
          type="file"
          accept="image/*,application/pdf"
          hidden
          onChange={(event) => {
            pick(event.target.files?.[0]);
            event.target.value = ""; // permite volver a elegir el mismo archivo
          }}
        />
        {file ? (
          <div className="mt-2 flex items-center gap-3 rounded-lg border border-edge px-3 py-2">
            {isImage ? (
              <ImageIcon className="size-5 shrink-0 text-leaf" aria-hidden="true" />
            ) : (
              <FileText className="size-5 shrink-0 text-leaf" aria-hidden="true" />
            )}
            <p className="min-w-0 flex-1 truncate font-medium">{file.name}</p>
            <p className="shrink-0 text-[0.9375rem] text-soft">{fileSize(file.size)}</p>
            <IconButton label="Quitar archivo" disabled={reading} onClick={() => onFile(null)}>
              <X className="size-5" aria-hidden="true" />
            </IconButton>
          </div>
        ) : (
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cx(
              "mt-2 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-dashed px-4 py-4 transition-colors",
              dragging ? "border-leaf bg-mint/50" : "border-edge"
            )}
          >
            <Button variant="secondary" disabled={reading} onClick={() => input.current?.click()}>
              <Upload className="size-4.5" aria-hidden="true" />
              Elegir archivo
            </Button>
            <p className="text-soft max-lg:hidden">o arrástralo aquí</p>
          </div>
        )}
        <p className="mt-2 text-[0.9375rem] text-soft">
          Las fotos se leen mejor si el texto es impreso y la tomas de frente, con buena luz. La letra a mano no se
          lee bien.
        </p>
      </div>

      {error && (
        <p role="alert" className="mt-5 rounded-lg bg-brick-soft px-4 py-3 font-medium text-brick">
          {error}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-end gap-4">
        <p role="status" className="mr-auto flex items-center gap-2.5 text-soft">
          {reading && (
            <>
              <BotFace mood="busy" className="size-7 text-pine [--eyes:var(--color-live)]" />
              {!file
                ? "Organizando la información…"
                : isImage
                  ? "Leyendo la imagen… puede tardar hasta un minuto."
                  : "Leyendo el PDF…"}
            </>
          )}
        </p>
        <Button busy={reading} disabled={!text.trim() && !file} onClick={onRead}>
          Leer información
        </Button>
      </div>
    </section>
  );
}

/* ------------------------------ 2. Revisar ------------------------------ */

function ReviewStep({
  result,
  priceRows,
  faqRows,
  removeSamples,
  onPrices,
  onFaqs,
  onRemoveSamples,
  onFixText,
}: {
  result: ReadResponse;
  priceRows: PriceRow[];
  faqRows: FaqRow[];
  removeSamples: boolean;
  onPrices: (rows: PriceRow[]) => void;
  onFaqs: (rows: FaqRow[]) => void;
  onRemoveSamples: (remove: boolean) => void;
  onFixText: () => void;
}) {
  const { proposal, source } = result;
  const total = priceRows.length + faqRows.length;
  const found = list([
    priceRows.length > 0 && plural(priceRows.length, "precio", "precios"),
    faqRows.length > 0 && plural(faqRows.length, "respuesta", "respuestas"),
  ]);
  const unchanged = proposal.unchanged.prices + proposal.unchanged.faqs;
  const already = list([
    proposal.unchanged.prices > 0 && plural(proposal.unchanged.prices, "precio", "precios"),
    proposal.unchanged.faqs > 0 && plural(proposal.unchanged.faqs, "respuesta", "respuestas"),
  ]);

  const setPrice = (index: number, values: Partial<PriceRow>) =>
    onPrices(priceRows.map((row, i) => (i === index ? { ...row, ...values } : row)));
  const setFaq = (index: number, values: Partial<FaqRow>) =>
    onFaqs(faqRows.map((row, i) => (i === index ? { ...row, ...values } : row)));

  return (
    <div className="mt-6">
      <h2 className="display text-xl">
        {total === 1 ? "Se encontró" : "Se encontraron"} {found}
      </h2>
      <p className="mt-1 text-soft">
        Corrige lo que haga falta y desmarca lo que no quieras guardar.
        {unchanged > 0 && ` Además, ${already} ya ${unchanged === 1 ? "estaba guardado" : "estaban guardados"} igual.`}
      </p>

      {source.usedOcr && (
        <p className="mt-4 rounded-lg bg-sun-soft px-4 py-3 font-medium">
          Esto se leyó de una imagen. Revisa bien cada precio: una foto borrosa puede cambiar un número.
        </p>
      )}

      {priceRows.length > 0 && (
        <section aria-labelledby="importar-precios" className="mt-7">
          <SectionHeader
            id="importar-precios"
            title="Precios"
            rows={priceRows}
            onToggleAll={(checked) => onPrices(priceRows.map((row) => ({ ...row, checked })))}
          />
          <ul className="mt-3 divide-y divide-line rounded-2xl bg-paper">
            {priceRows.map((row, index) => (
              <Row
                key={index}
                checked={row.checked}
                label={`Guardar ${row.name || "este producto"}`}
                onToggle={(checked) => setPrice(index, { checked })}
              >
                <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2 sm:grid-cols-[minmax(0,1fr)_8.5rem_5.5rem]">
                  <input
                    value={row.name}
                    maxLength={255}
                    aria-label="Producto o servicio"
                    onChange={(event) => setPrice(index, { name: event.target.value })}
                    className={cx(inputClass, "h-11 font-semibold max-sm:col-span-2 lg:h-10")}
                  />
                  <input
                    value={row.price}
                    maxLength={50}
                    aria-label={`Precio de ${row.name}`}
                    onChange={(event) => setPrice(index, { price: event.target.value })}
                    className={cx(inputClass, "h-11 tabular-nums lg:h-10")}
                  />
                  <select
                    value={row.currency}
                    aria-label={`Moneda de ${row.name}`}
                    onChange={(event) => setPrice(index, { currency: event.target.value })}
                    className={cx(inputClass, "h-11 lg:h-10")}
                  >
                    <option value="MXN">MXN</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
                {row.details && (
                  <input
                    value={row.description}
                    maxLength={2000}
                    aria-label={`Descripción de ${row.name}`}
                    placeholder="Descripción (opcional)"
                    onChange={(event) => setPrice(index, { description: event.target.value })}
                    className={cx(inputClass, "mt-2 h-11 text-[0.9375rem] lg:h-10")}
                  />
                )}
                {row.existing && (
                  <p className="mt-2 text-[0.9375rem] text-soft">
                    Ya lo tienes en {formatPrice(row.existing.price, row.existing.currency)}. Se actualizará el precio.
                  </p>
                )}
              </Row>
            ))}
          </ul>
          {proposal.samplePrices > 0 && (
            <label className="mt-3 flex items-start gap-3 rounded-xl bg-sun-soft px-4 py-3">
              <input
                type="checkbox"
                checked={removeSamples}
                onChange={(event) => onRemoveSamples(event.target.checked)}
                className="mt-0.5 size-5 shrink-0 accent-leaf"
              />
              <span>
                <span className="font-semibold">
                  Quitar {proposal.samplePrices === 1 ? "el precio de ejemplo" : `los ${proposal.samplePrices} precios de ejemplo`}
                </span>
                <span className="block text-ink/75">
                  Son los productos inventados que venían con el panel. Así el bot solo da tus precios.
                </span>
              </span>
            </label>
          )}
        </section>
      )}

      {faqRows.length > 0 && (
        <section aria-labelledby="importar-respuestas" className="mt-8">
          <SectionHeader
            id="importar-respuestas"
            title="Respuestas"
            rows={faqRows}
            onToggleAll={(checked) => onFaqs(faqRows.map((row) => ({ ...row, checked })))}
          />
          <ul className="mt-3 divide-y divide-line rounded-2xl bg-paper">
            {faqRows.map((row, index) => (
              <Row
                key={index}
                checked={row.checked}
                label={`Guardar ${row.question || "esta respuesta"}`}
                onToggle={(checked) => setFaq(index, { checked })}
              >
                <input
                  value={row.question}
                  maxLength={255}
                  aria-label="Pregunta"
                  onChange={(event) => setFaq(index, { question: event.target.value })}
                  className={cx(inputClass, "h-11 font-semibold lg:h-10")}
                />
                <textarea
                  value={row.answer}
                  maxLength={4000}
                  aria-label={`Respuesta a ${row.question}`}
                  onChange={(event) => setFaq(index, { answer: event.target.value })}
                  className={cx(
                    inputClass,
                    "mt-2 block field-sizing-content min-h-20 resize-y py-2.5 font-chat text-[0.9375rem] leading-normal"
                  )}
                />
                <details className="mt-2">
                  <summary className="text-[0.9375rem] text-soft">
                    <span className="font-medium text-ink">Palabras clave:</span> {row.keywords}
                  </summary>
                  <label htmlFor={`importar-claves-${index}`} className="mt-2 block text-[0.9375rem] text-soft">
                    Si el mensaje trae alguna, el bot manda esta respuesta.
                  </label>
                  <div className="mt-1">
                    <WordsInput
                      id={`importar-claves-${index}`}
                      words={row.keywords.split(",").map((word) => word.trim()).filter(Boolean)}
                      onChange={(words) => setFaq(index, { keywords: words.join(", ") })}
                    />
                  </div>
                </details>
                {row.existing && (
                  <p className="mt-2 text-[0.9375rem] text-soft">
                    {row.existing.sample
                      ? "Reemplaza la respuesta de ejemplo que venía con el panel."
                      : `Ya tienes una respuesta para esto (“${row.existing.question}”). Si la marcas, se reemplaza por esta.`}
                  </p>
                )}
              </Row>
            ))}
          </ul>
        </section>
      )}

      {source.kind !== "text" && (
        <details className="mt-7 rounded-xl border border-line px-4 py-3">
          <summary className="font-semibold">Ver el texto que se leyó</summary>
          <pre className="mt-3 max-h-80 overflow-auto font-chat text-[0.9375rem] leading-normal whitespace-pre-wrap text-soft">
            {result.text}
          </pre>
          <Button variant="secondary" size="sm" className="mt-3 mb-1" onClick={onFixText}>
            Corregir el texto y leerlo otra vez
          </Button>
        </details>
      )}
    </div>
  );
}

function SectionHeader({
  id,
  title,
  rows,
  onToggleAll,
}: {
  id: string;
  title: string;
  rows: { checked: boolean }[];
  onToggleAll: (checked: boolean) => void;
}) {
  const marked = rows.filter((row) => row.checked).length;
  return (
    <div className="flex items-center justify-between gap-4">
      <h3 id={id} className="display text-lg">
        {title} <span className="font-normal text-soft">· {marked} de {rows.length}</span>
      </h3>
      {rows.length > 1 && (
        <Button variant="quiet" size="sm" onClick={() => onToggleAll(marked === 0)}>
          {marked === 0 ? "Marcar todo" : "Desmarcar todo"}
        </Button>
      )}
    </div>
  );
}

function Row({
  checked,
  label,
  onToggle,
  children,
}: {
  checked: boolean;
  label: string;
  onToggle: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 px-4 py-4 sm:px-5">
      <input
        type="checkbox"
        checked={checked}
        aria-label={label}
        onChange={(event) => onToggle(event.target.checked)}
        className="mt-3 size-5 shrink-0 accent-leaf lg:mt-2.5"
      />
      <div className={cx("min-w-0 flex-1 transition-opacity", !checked && "opacity-50")}>{children}</div>
    </li>
  );
}

/* ------------------------------- 3. Listo ------------------------------- */

function DoneStep({ counts, onAgain }: { counts: Counts; onAgain: () => void }) {
  const saved = counts.addedPrices + counts.updatedPrices + counts.addedFaqs + counts.updatedFaqs;
  const parts = list([
    counts.addedPrices > 0 && plural(counts.addedPrices, "precio nuevo", "precios nuevos"),
    counts.updatedPrices > 0 && plural(counts.updatedPrices, "precio actualizado", "precios actualizados"),
    counts.addedFaqs > 0 && plural(counts.addedFaqs, "respuesta nueva", "respuestas nuevas"),
    counts.updatedFaqs > 0 && plural(counts.updatedFaqs, "respuesta actualizada", "respuestas actualizadas"),
  ]);
  return (
    <section className="mt-6 flex items-end gap-3 sm:gap-5">
      <BotFace mood="awake" className="size-12 text-pine [--eyes:var(--color-live)] sm:size-[4.5rem]" />
      <div className="mb-3 rounded-2xl rounded-bl-none bg-paper px-5 py-4 sm:px-7 sm:py-5">
        <h2 className="display text-[1.375rem] sm:text-[1.75rem]">Listo, ya lo aprendí.</h2>
        <p className="mt-2 text-soft">
          {saved === 1 ? "Se guardó" : "Se guardaron"} {parts}.
          {counts.removedSamples > 0 &&
            ` Se ${counts.removedSamples === 1 ? "quitó 1 precio" : `quitaron ${counts.removedSamples} precios`} de ejemplo.`}{" "}
          Pruébalo antes de que te escriba un cliente.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/probar" className={buttonClass({ size: "sm" })}>
            Probar el bot
          </Link>
          {counts.addedPrices + counts.updatedPrices > 0 && (
            <Link href="/precios" className={buttonClass({ variant: "secondary", size: "sm" })}>
              Ver precios
            </Link>
          )}
          {counts.addedFaqs + counts.updatedFaqs > 0 && (
            <Link href="/respuestas" className={buttonClass({ variant: "secondary", size: "sm" })}>
              Ver respuestas
            </Link>
          )}
          <Button variant="secondary" size="sm" onClick={onAgain}>
            Cargar otro
          </Button>
        </div>
      </div>
    </section>
  );
}
