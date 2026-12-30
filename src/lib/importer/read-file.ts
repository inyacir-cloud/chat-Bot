// Saca el texto de un archivo subido: un PDF (con texto o escaneado) o una imagen.
// Todo se hace en este servidor: el archivo no se envía a ningún servicio externo.
import fs from "fs";
import os from "os";
import path from "path";

/** Error con un mensaje pensado para mostrarse en el panel. */
export class ReadError extends Error {}

export type FileText = {
  text: string;
  kind: "pdf" | "image";
  /** El texto se leyó de una imagen (foto o PDF escaneado): puede traer errores. */
  usedOcr: boolean;
  pages: number;
};

const MAX_PDF_PAGES = 30;
const MAX_OCR_PAGES = 4;
const OCR_TIMEOUT_MS = 120_000;
const OCR_IDLE_MS = 60_000;
/**
 * Dos formas de buscar el texto en la imagen: detección automática de zonas y "texto
 * disperso". Cada una encuentra cosas que la otra no (en las pruebas, una perdía todos
 * los precios de una foto grande y la otra dos precios de una foto inclinada), así que
 * se hacen las dos pasadas y se juntan las palabras.
 */
const OCR_PASSES = ["3", "11"];

export async function readUpload(buffer: Buffer): Promise<FileText> {
  if (buffer.subarray(0, 1024).includes("%PDF-")) return readPdf(buffer);
  const text = await ocr(buffer);
  return { text, kind: "image", usedOcr: true, pages: 1 };
}

/* -------------------------------- PDF -------------------------------- */

type Piece = { str: string; x: number; y: number; width: number; height: number };

/**
 * Reconstruye los renglones a partir de la posición de cada pedazo de texto. Así el
 * nombre y el precio de una tabla quedan en el mismo renglón aunque estén en columnas.
 */
function layoutLines(pieces: Piece[]): string[] {
  const rows: { y: number; height: number; pieces: Piece[] }[] = [];
  for (const piece of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - piece.y) <= Math.max(2, row.height * 0.45)) row.pieces.push(piece);
    else rows.push({ y: piece.y, height: piece.height, pieces: [piece] });
  }
  const lines: string[] = [];
  const usual = median(rows.slice(1).map((row, index) => rows[index].y - row.y));
  rows.forEach((row, index) => {
    const previous = rows[index - 1];
    // Un espacio claramente mayor al normal entre renglones separa secciones
    if (previous && previous.y - row.y > usual * 1.6) lines.push("");
    let line = "";
    let end = Number.NEGATIVE_INFINITY;
    for (const piece of row.pieces.sort((a, b) => a.x - b.x)) {
      const gap = piece.x - end;
      if (line) line += gap > piece.height * 1.8 ? "    " : gap > piece.height * 0.18 ? " " : "";
      line += piece.str;
      end = piece.x + piece.width;
    }
    lines.push(line.trimEnd());
  });
  return lines;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function readPdf(buffer: Buffer): Promise<FileText> {
  const { getDocumentProxy, extractImages } = await import("unpdf");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
  } catch (err) {
    const name = `${(err as Error)?.name} ${(err as Error)?.message}`;
    if (/password/i.test(name)) {
      throw new ReadError("El PDF está protegido con contraseña. Quítasela o sube fotos de las páginas.");
    }
    throw new ReadError("No se pudo abrir el PDF. Puede estar dañado; prueba con otro archivo o con una foto.");
  }

  const pages = Math.min(pdf.numPages, MAX_PDF_PAGES);
  const texts: string[] = [];
  for (let number = 1; number <= pages; number++) {
    const page = await pdf.getPage(number);
    const content = await page.getTextContent();
    const pieces: Piece[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [a, , , d, x, y] = item.transform as number[];
      pieces.push({ str: item.str, x, y, width: item.width, height: item.height || Math.abs(d) || Math.abs(a) || 10 });
    }
    texts.push(layoutLines(pieces).join("\n"));
  }
  const text = texts.join("\n\n").trim();
  if (text.replace(/\P{L}/gu, "").length >= 20) return { text, kind: "pdf", usedOcr: false, pages: pdf.numPages };

  // Sin texto: es un PDF escaneado. Se lee la imagen de cada página.
  const scanned: string[] = [];
  for (let number = 1; number <= Math.min(pdf.numPages, MAX_OCR_PAGES); number++) {
    const images = await extractImages(pdf, number).catch(() => []);
    const largest = images.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!largest || largest.width * largest.height < 200 * 200) continue;
    const sharp = (await import("sharp")).default;
    const png = await sharp(Buffer.from(largest.data.buffer, largest.data.byteOffset, largest.data.byteLength), {
      raw: { width: largest.width, height: largest.height, channels: 4 },
    })
      .png()
      .toBuffer();
    scanned.push(await ocr(png));
  }
  const scannedText = scanned.join("\n\n").trim();
  if (!scannedText) {
    throw new ReadError("Ese PDF no trae texto que se pueda leer. Sube una foto de la página o pega el texto.");
  }
  return { text: scannedText, kind: "pdf", usedOcr: true, pages: pdf.numPages };
}

/* ------------------------------ Imágenes ------------------------------ */

/** Deja la imagen como mejor la lee el OCR: derecha, de buen tamaño, en grises y con texto oscuro. */
async function prepareImage(input: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  try {
    const upright = sharp(input, { failOn: "none", limitInputPixels: 80_000_000 }).rotate();
    const meta = await upright.metadata();
    const long = Math.max(meta.width ?? 0, meta.height ?? 0);
    if (!long) throw new Error("sin tamaño");
    const target = Math.round(long > 2400 ? 2400 : long < 1500 ? Math.min(long * 2.5, 1800) : long);
    const gray = await upright
      .resize({ width: target, height: target, fit: "inside" })
      .flatten({ background: "#ffffff" })
      .grayscale()
      .normalize()
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();
    const { channels } = await sharp(gray).stats();
    // Letras claras sobre fondo oscuro (pizarrón, menú negro): se invierte
    if (channels[0].mean >= 110) return gray;
    return sharp(gray).negate().withMetadata({ density: 300 }).png().toBuffer();
  } catch {
    throw new ReadError("No se pudo abrir esa imagen. Súbela como JPG o PNG.");
  }
}

type OcrWorker = {
  recognize: (
    image: Buffer,
    options: object,
    output: { text: boolean; tsv: boolean }
  ) => Promise<{ data: { tsv: string | null } }>;
  setParameters: (params: Record<string, string>) => Promise<unknown>;
  terminate: () => Promise<unknown>;
};

const globalForOcr = globalThis as typeof globalThis & {
  __ocr?: { worker: Promise<OcrWorker> | null; queue: Promise<unknown>; idle: ReturnType<typeof setTimeout> | null };
};
globalForOcr.__ocr ??= { worker: null, queue: Promise.resolve(), idle: null };

async function createOcrWorker(): Promise<OcrWorker> {
  const mod = await import("tesseract.js");
  const tesseract = (mod as unknown as { default?: typeof mod }).default ?? mod;
  // El modelo de español viene con el proyecto; si faltara, se descarga y se guarda en temporales
  const local = path.join(process.cwd(), "src", "ocr");
  const hasLocal = fs.existsSync(path.join(local, "spa.traineddata.gz"));
  const worker = (await tesseract.createWorker(
    "spa",
    1,
    hasLocal ? { langPath: local, gzip: true, cacheMethod: "none" } : { cachePath: os.tmpdir() }
  )) as unknown as OcrWorker;
  return worker;
}

async function stopOcrWorker() {
  const state = globalForOcr.__ocr!;
  const worker = state.worker;
  state.worker = null;
  if (state.idle) clearTimeout(state.idle);
  state.idle = null;
  await worker?.then((w) => w.terminate()).catch(() => {});
}

/** Lee el texto de una imagen. Se atiende una a la vez para no saturar el servidor. */
function ocr(input: Buffer): Promise<string> {
  const state = globalForOcr.__ocr!;
  const job = async () => {
    const image = await prepareImage(input);
    if (state.idle) clearTimeout(state.idle);
    state.worker ??= createOcrWorker();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const worker = await state.worker;
      const readAll = async () => {
        const passes: Word[][] = [];
        for (const mode of OCR_PASSES) {
          await worker.setParameters({ tessedit_pageseg_mode: mode });
          const result = await worker.recognize(image, {}, { text: false, tsv: true });
          passes.push(wordsFromTsv(result.data.tsv ?? "", mode));
        }
        return passes;
      };
      const passes = await Promise.race([
        readAll(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new ReadError("timeout")), OCR_TIMEOUT_MS);
        }),
      ]);
      // El motor se apaga solo si nadie más sube imágenes, para liberar memoria
      state.idle = setTimeout(() => void stopOcrWorker(), OCR_IDLE_MS);
      return cleanOcrText(linesFromWords(mergePasses(passes)).join("\n"));
    } catch (err) {
      await stopOcrWorker();
      if (err instanceof ReadError && err.message === "timeout") {
        throw new ReadError("La lectura tardó demasiado. Prueba con una foto más pequeña o recortada.");
      }
      console.error("[importar] falló la lectura de la imagen:", err);
      throw new ReadError("No se pudo leer la imagen. Intenta de nuevo o pega el texto.");
    } finally {
      clearTimeout(timer);
    }
  };
  const run = state.queue.then(job, job);
  state.queue = run.catch(() => {});
  return run;
}

type Word = { x: number; top: number; cy: number; width: number; height: number; line: string; text: string };

/**
 * Palabras de una pasada del OCR con su posición. Descarta las líneas de puntos
 * ("Corte ........ $150") y lo que se leyó con muy poca certeza.
 */
function wordsFromTsv(tsv: string, pass: string): Word[] {
  const words: Word[] = [];
  for (const row of tsv.split("\n")) {
    const cell = row.split("\t");
    const text = cell[11]?.trim();
    if (cell[0] !== "5" || !text || Number(cell[10]) < 30) continue;
    if (/^[.\-_·…—–:,;'"`~|=]+$/.test(text) && !/^[-–—·•|]$/.test(text)) continue;
    const [x, top, width, height] = [Number(cell[6]), Number(cell[7]), Number(cell[8]), Number(cell[9])];
    words.push({ x, top, cy: top + height / 2, width, height, line: `${pass}.${cell[2]}.${cell[3]}.${cell[4]}`, text });
  }
  return words;
}

/** Parte de la pasada que más leyó y le suma las palabras que solo encontró la otra. */
function mergePasses(passes: Word[][]): Word[] {
  const [main, ...others] = [...passes].sort((a, b) => b.length - a.length);
  const merged = [...(main ?? [])];
  const overlaps = (a: Word, b: Word) => {
    const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const height = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
    const centerInside = b.cy > a.top && b.cy < a.top + a.height && b.x + b.width / 2 > a.x && b.x + b.width / 2 < a.x + a.width;
    return centerInside || (width > 0 && height > 0 && width * height > 0.3 * Math.min(a.width * a.height, b.width * b.height));
  };
  for (const word of others.flat()) if (!merged.some((known) => overlaps(known, word))) merged.push(word);
  return merged;
}

/**
 * Arma los renglones con la posición de cada palabra, para que el nombre y su precio
 * queden juntos, y compensa la inclinación de una foto tomada un poco chueca.
 */
function linesFromWords(words: Word[]): string[] {
  if (words.length === 0) return [];

  // Inclinación: pendiente típica de los renglones largos que detectó el OCR
  const byLine = new Map<string, Word[]>();
  for (const word of words) byLine.set(word.line, [...(byLine.get(word.line) ?? []), word]);
  const slopes: number[] = [];
  byLine.forEach((list) => {
    const first = list[0];
    const last = list[list.length - 1];
    if (list.length >= 2 && last.x - first.x > first.height * 6) slopes.push((last.cy - first.cy) / (last.x - first.x));
  });
  const slope = slopes.length >= 2 ? median(slopes) : 0;

  const rows: { cy: number; height: number; words: Word[] }[] = [];
  for (const word of words.sort((a, b) => a.cy - slope * a.x - (b.cy - slope * b.x))) {
    const level = word.cy - slope * word.x;
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.cy - level) < Math.max(row.height, word.height) * 0.55) {
      row.words.push(word);
      row.cy = (row.cy * (row.words.length - 1) + level) / row.words.length;
      row.height = Math.max(row.height, word.height);
    } else rows.push({ cy: level, height: word.height, words: [word] });
  }

  const usual = median(rows.slice(1).map((row, index) => row.cy - rows[index].cy));
  const lines: string[] = [];
  rows.forEach((row, index) => {
    if (index > 0 && row.cy - rows[index - 1].cy > usual * 1.6) lines.push("");
    let line = "";
    let end = 0;
    for (const word of row.words.sort((a, b) => a.x - b.x)) {
      if (line) line += word.x - end > row.height * 1.6 ? "    " : " ";
      line += word.text;
      end = word.x + word.width;
    }
    // Un renglón sin una sola palabra o número legible es ruido (bordes, sombras)
    if (/[\p{L}\d]{3}/u.test(line) || /\d/.test(line)) lines.push(line);
  });
  return lines;
}

/** Corrige confusiones típicas del OCR con los precios: "S150" o "$ 150" por "$150". */
function cleanOcrText(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/(^|\s)[S§](?=\d{2,}(?:[.,]\d{1,3})*\s*$)/g, "$1$")
        .replace(/\$\s+(?=\d)/g, "$")
        .replace(/[|¦]+\s*$/g, "")
        .trimEnd()
    )
    .join("\n")
    .trim();
}
