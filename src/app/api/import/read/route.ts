import { fail, ok, textField } from "@/lib/api";
import { compareWithExisting } from "@/lib/importer/compare";
import { extractFromText } from "@/lib/importer/extract";
import { ReadError, readUpload } from "@/lib/importer/read-file";
import { listFaqs, listPrices } from "@/lib/panel-data";

export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT = 60_000;

/**
 * Lee un texto pegado y/o un archivo (imagen o PDF) y propone precios y respuestas.
 * No guarda nada: la propuesta se revisa en el panel y se aplica con /api/import/apply.
 */
export async function POST(req: Request) {
  // Se revisa el tamaño antes de recibir el cuerpo completo, para no cargar en memoria algo enorme
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 512 * 1024) {
    return fail("El archivo pesa más de 10 MB. Sube uno más ligero o una foto de la página que necesitas.", 413);
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("No se recibió la información. Intenta de nuevo.");
  }
  const typed = textField(form.get("text"), MAX_TEXT) ?? "";
  const file = form.get("file");

  let fromFile = "";
  let source: { kind: "text" | "pdf" | "image"; usedOcr: boolean } = { kind: "text", usedOcr: false };
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_FILE_BYTES) {
      return fail("El archivo pesa más de 10 MB. Sube uno más ligero o una foto de la página que necesitas.", 413);
    }
    try {
      const read = await readUpload(Buffer.from(await file.arrayBuffer()));
      fromFile = read.text;
      source = { kind: read.kind, usedOcr: read.usedOcr };
    } catch (err) {
      if (err instanceof ReadError) return fail(err.message, 422);
      console.error("[importar] error al leer el archivo:", err);
      return fail("No se pudo leer el archivo. Prueba con otro o pega el texto.", 500);
    }
    if (fromFile.replace(/[^\p{L}\d]/gu, "").length < 6 && !typed) {
      return fail(
        "No se encontró texto en el archivo. Si es una foto, tómala de frente, con buena luz y sin recortar los precios; o pega el texto.",
        422
      );
    }
  }

  const text = [typed, fromFile].filter(Boolean).join("\n\n").slice(0, MAX_TEXT);
  if (!text.trim()) return fail("Escribe la información o sube un archivo.");

  const found = extractFromText(text);
  const [faqs, prices] = await Promise.all([listFaqs(), listPrices()]);
  return ok({ text, source, proposal: compareWithExisting(found, faqs, prices), unused: found.unused });
}
