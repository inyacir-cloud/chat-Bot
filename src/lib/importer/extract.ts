// Convierte texto libre (pegado, sacado de un PDF o leído de una foto) en una propuesta
// de precios y respuestas. Es lógica pura, sin base de datos ni servicios externos:
// se puede probar con textos de ejemplo y siempre da el mismo resultado.
import { normalizeText, suggestKeywords } from "@/lib/bot-engine";

export type ProposedPrice = {
  name: string;
  /** "150" si es un número; texto libre si no: "Desde $500", "$85 por kg". */
  price: string;
  currency: string;
  description: string;
  /** Categoría u otras formas de pedirlo, separadas por coma. */
  keywords: string;
};

export type ProposedFaq = {
  question: string;
  keywords: string;
  answer: string;
  priority: number;
  /** Tema conocido (horario, ubicación...) o null si es una pregunta propia del negocio. */
  topic: string | null;
};

export type Extraction = { prices: ProposedPrice[]; faqs: ProposedFaq[]; unused: string[] };

const MAX_PRICES = 200;
const MAX_FAQS = 40;
const MAX_ANSWER = 1500;

/* ------------------------------- Temas ------------------------------- */

type Topic = {
  id: string;
  question: string;
  title: string;
  keywords: string;
  priority: number;
  /** Los precios son parte natural de la respuesta ("Envío local $50"). */
  allowsAmounts?: boolean;
  /** Etiqueta sola o antes de dos puntos: "Horario:", "FORMAS DE PAGO". */
  label: RegExp;
  /** Frase sin etiqueta: "Abrimos de lunes a sábado". Recibe el texto original y el normalizado. */
  content: (raw: string, norm: string) => boolean;
  /** Pregunta de un cliente: "¿a qué hora abren?". */
  ask: RegExp;
  /**
   * Pregunta general del tema: "¿Qué formas de pago aceptan?". Solo una pregunta así puede
   * quedarse con todas las palabras clave del tema; "¿Aceptan tarjeta? Sí" contesta algo
   * más específico y no debe salir cuando pregunten por transferencias.
   */
  general: RegExp;
};

const DAY =
  /\b(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|entre semana|fines? de semana|dias? festivos?|todos los dias|diario|lun (a |al )?(jue|vie|sab|dom)|l (a )?(v|s|d))\b/;
const TIME_RAW =
  /\b\d{1,2}(?::\d{2})?\s?(?:a\.?\s?m\.?|p\.?\s?m\.?|hrs?\.?|horas|h)(?![\p{L}])|\b\d{1,2}:\d{2}\b/iu;
const TIME_NORM = /\bde (las )?\d{1,2} (a|al) (las )?\d{1,2}\b/;
const TIME_LOOSE = /\b\d{1,2} (a|al) (las )?\d{1,2}\b/;
const ALL_DAY = /\b(24 horas|24 hrs|24 7)\b/;
const SERVICE_WORD = /\b(abiertos?|abrimos|atencion|atendemos|servicio|horario)\b/;
const PHONE = /(?:\+?\d[\s().-]{0,2}){10,}/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const ADDRESS_WORD =
  /\b(calle|av|avda|avenida|blvd|boulevard|bulevar|calz|calzada|carretera|colonia|col|fracc|fraccionamiento|esquina|esq|c p|cp|manzana|lote)\b/;

const hasTime = (raw: string, norm: string) => TIME_RAW.test(raw) || TIME_NORM.test(norm);

const TOPICS: Topic[] = [
  {
    id: "horario",
    question: "¿Cuál es su horario de atención?",
    title: "🕐 *Horario de atención:*",
    keywords: "horario, horas, hora, abren, abierto, cierran, atienden",
    priority: 5,
    label:
      /^(horarios?|horarios? de (atencion|servicio|apertura|trabajo)|horas de (atencion|servicio)|dias y horarios?|dias de (atencion|servicio)|atencion)$/,
    content: (raw, norm) =>
      (DAY.test(norm) &&
        (hasTime(raw, norm) || TIME_LOOSE.test(norm) || /\b(abr|cerr|abiert|cerrad|atend|descans|laboramos)/.test(norm))) ||
      (/\b(abrimos|abierto|abiertos|cerramos|atendemos|horario)\b/.test(norm) &&
        (hasTime(raw, norm) || TIME_LOOSE.test(norm))) ||
      (ALL_DAY.test(norm) && SERVICE_WORD.test(norm)),
    ask: /\b(horarios?|a que hora|que dias|abren|cierran|abierto|abiertos|atienden)\b/,
    general: /\b(horarios?|a que hora|que dias|que horas)\b/,
  },
  {
    id: "ubicacion",
    question: "¿Dónde están ubicados?",
    title: "📍 *Ubicación:*",
    keywords: "ubicacion, direccion, donde, ubicados, encuentran, local, maps",
    priority: 4,
    label:
      /^(direccion|direcciones|ubicacion|ubicaciones|sucursal|sucursales|donde estamos|donde nos ubicamos|donde encontrarnos|como llegar|nos ubicamos|estamos en|encuentranos|encuentranos en|visitanos|visitanos en)$/,
    content: (raw, norm) =>
      /\b(estamos ubicados|nos ubicamos|nos encontramos en|encuentranos en|estamos en|ubicados en|visitanos en|google maps|maps app goo|goo gl maps|waze|como llegar)\b/.test(
        norm
      ) ||
      /maps\.app\.goo\.gl|goo\.gl\/maps|google\.[a-z.]+\/maps/i.test(raw) ||
      (ADDRESS_WORD.test(norm) && /\d/.test(raw) && !PRICE_SIGN.test(raw)),
    ask: /\b(donde (estan|se ubican|se encuentran|quedan|los encuentro|es)|ubicacion|direccion|ubicados|como llego|sucursal(es)?)\b/,
    general: /\b(donde (estan|se ubican|se encuentran|quedan|los encuentro)|ubicacion|direccion|ubicados|como llego)\b/,
  },
  {
    id: "envios",
    question: "¿Hacen envíos?",
    title: "📦 *Envíos:*",
    keywords: "envio, envios, entrega, entregan, paqueteria, envian, domicilio",
    priority: 4,
    allowsAmounts: true,
    label:
      /^(envios?|entregas?|envios y entregas|servicio a domicilio|entregas? a domicilio|envios? a domicilio|reparto|delivery|paqueteria|cobertura|zonas? de (entrega|envio|cobertura|reparto)|costos? de envio)$/,
    content: (_raw, norm) =>
      /\b(envios?|enviamos|entregas? a domicilio|servicio a domicilio|a domicilio|paqueteria|entregamos|repartimos|mandamos a|llevamos a|delivery)\b/.test(
        norm
      ),
    ask: /\b(envios?|envian|entregan|entregas?|domicilio|paqueteria|mandan)\b/,
    general: /\b(envios?|servicio a domicilio|entregas? a domicilio)\b/,
  },
  {
    id: "pagos",
    question: "¿Qué métodos de pago aceptan?",
    title: "💳 *Métodos de pago:*",
    keywords: "pago, metodos, pagar, tarjeta, transferencia, efectivo, oxxo, paypal",
    priority: 3,
    allowsAmounts: true,
    label: /^(formas? de pago|metodos? de pago|pagos?|medios de pago|opciones de pago|como pagar|aceptamos)$/,
    content: (_raw, norm) =>
      /\b(formas? de pago|metodos? de pago|aceptamos (pagos?|tarjetas?|efectivo|transferencias?)|pagos? (en|con|por) (efectivo|tarjeta|transferencia)|meses sin intereses|transferencias? bancarias?|tarjetas? de (credito|debito)|mercado pago|paypal|solo efectivo|pago contra entrega|contra entrega)\b/.test(
        norm
      ),
    ask: /\b(pagos?|pagar|tarjetas?|transferencias?|efectivo|meses sin intereses|paypal)\b/,
    general: /\b(pagos?|como (puedo |se puede )?pagar|formas de pagar)\b/,
  },
  {
    id: "contacto",
    question: "¿Cuál es el número de contacto?",
    title: "📞 *Contacto:*",
    keywords: "telefono, numero, contacto, llamar, whatsapp, correo, email",
    priority: 3,
    label:
      /^(telefonos?|tel|tels|cel|celular|whatsapp|whats|contacto|contactanos|correo|correo electronico|email|e mail|mail|llamanos|informes|mas informacion|citas e informes|pedidos)$/,
    content: (raw, norm) =>
      EMAIL.test(raw) ||
      (PHONE.test(raw) && !PRICE_SIGN.test(raw)) ||
      /\b(llamanos|marcanos|escribenos|contactanos)\b/.test(norm),
    ask: /\b(telefono|numero|contacto|llamar|llamo|whatsapp|correo|email)\b/,
    general: /\b(telefono|numero|contacto|whatsapp|correo)\b/,
  },
  {
    id: "facturacion",
    question: "¿Hacen factura?",
    title: "🧾 *Facturación:*",
    keywords: "factura, facturas, facturan, facturar, facturacion, cfdi",
    priority: 3,
    label: /^(facturas?|facturacion|facturamos)$/,
    content: (_raw, norm) => /\b(facturas?|facturamos|facturacion|cfdi)\b/.test(norm),
    ask: /\b(facturas?|facturan|facturar|facturacion|cfdi)\b/,
    general: /\bfactura/,
  },
  {
    id: "devoluciones",
    question: "¿Aceptan cambios o devoluciones?",
    title: "🔄 *Cambios y devoluciones:*",
    keywords: "devolucion, devoluciones, devolver, cambio, cambios, cambiar, reembolso",
    priority: 3,
    label:
      /^(devoluciones|cambios|cambios y devoluciones|devoluciones y cambios|politicas? de (cambios|devolucion|devoluciones)|reembolsos?)$/,
    content: (_raw, norm) =>
      /\b(devoluciones?|reembolsos?|no hay cambios|no se aceptan cambios|aceptamos cambios|cambios (de talla|fisicos|dentro))\b/.test(
        norm
      ),
    ask: /\b(devoluciones?|devolver|reembolsos?|cambios?|cambiar)\b/,
    general: /\b(devoluciones?|cambios|reembolsos?)\b/,
  },
  {
    id: "garantia",
    question: "¿Tienen garantía?",
    title: "✅ *Garantía:*",
    keywords: "garantia, garantias",
    priority: 3,
    label: /^garantias?$/,
    content: (_raw, norm) => /\bgarantias?\b/.test(norm),
    ask: /\bgarantias?\b/,
    general: /\bgarantias?\b/,
  },
  {
    id: "estacionamiento",
    question: "¿Tienen estacionamiento?",
    title: "🚗 *Estacionamiento:*",
    keywords: "estacionamiento, estacionar, estacionarme, parking",
    priority: 3,
    label: /^(estacionamiento|parking|valet parking)$/,
    content: (_raw, norm) => /\b(estacionamiento|parking|valet)\b/.test(norm),
    ask: /\b(estacionamiento|estacionar|estacionarme|parking)\b/,
    general: /\b(estacionamiento|parking)\b/,
  },
  {
    id: "citas",
    question: "¿Cómo hago una cita o reservación?",
    title: "📅 *Citas y reservaciones:*",
    keywords: "cita, citas, reservar, reservacion, reservaciones, reserva, agendar, apartar",
    priority: 3,
    allowsAmounts: true,
    label: /^(citas?|reservaciones?|reservas?|agenda|agendar|agendar cita|previa cita|apartados?)$/,
    content: (_raw, norm) =>
      /\b(previa cita|agenda tu cita|agendar (una |tu )?cita|reservaciones?|para reservar|reserva tu|sin cita|con cita|cita previa|haz tu cita|apartar con|para apartar)\b/.test(
        norm
      ),
    ask: /\b(citas?|reservar|reservaciones?|reservas?|agendar|apartar)\b/,
    general: /\b(citas?|reservaciones?|reservar|agendar)\b/,
  },
  {
    id: "promociones",
    question: "¿Tienen promociones?",
    title: "🎉 *Promociones:*",
    keywords: "promocion, promociones, promo, descuento, descuentos, oferta, ofertas",
    priority: 3,
    allowsAmounts: true,
    label: /^(promociones?|promos?|ofertas?|descuentos?)$/,
    content: (_raw, norm) => /\b(promocion(es)?|promo|descuentos?|ofertas?|2x1|3x2)\b/.test(norm),
    ask: /\b(promocion(es)?|promos?|descuentos?|ofertas?)\b/,
    general: /\b(promocion(es)?|descuentos?|ofertas?)\b/,
  },
  {
    id: "mayoreo",
    question: "¿Venden por mayoreo?",
    title: "🛒 *Mayoreo:*",
    keywords: "mayoreo, mayorista, mayoristas",
    priority: 3,
    allowsAmounts: true,
    label: /^(mayoreo|ventas? (al|por|de) mayoreo|precios? (de|por) mayoreo|mayoristas?)$/,
    content: (_raw, norm) => /\b(mayoreo|mayoristas?)\b/.test(norm),
    ask: /\b(mayoreo|mayoristas?)\b/,
    general: /\bmayoreo\b/,
  },
  {
    id: "redes",
    question: "¿Tienen redes sociales o página web?",
    title: "🌐 *Redes y página web:*",
    keywords: "facebook, instagram, tiktok, redes, pagina, sitio, web",
    priority: 3,
    label: /^(redes|redes sociales|facebook|fb|instagram|ig|tiktok|pagina|pagina web|sitio|sitio web|web|siguenos)$/,
    content: (raw) => /(facebook|instagram|tiktok|fb\.com|www\.|https?:\/\/)/i.test(raw),
    ask: /\b(facebook|instagram|tiktok|redes|pagina web|sitio web)\b/,
    general: /\b(redes|facebook|instagram|pagina web|sitio web)\b/,
  },
];

/** Palabra clave que identifica cada tema, para encontrar la respuesta que ya lo cubre. */
export const TOPIC_ANCHORS: Record<string, string[]> = {
  horario: ["horario"],
  ubicacion: ["ubicacion", "direccion"],
  envios: ["envio"],
  pagos: ["pago"],
  contacto: ["telefono", "contacto"],
  facturacion: ["factura"],
  devoluciones: ["devolucion"],
  garantia: ["garantia"],
  estacionamiento: ["estacionamiento"],
  citas: ["cita", "reservacion"],
  promociones: ["promocion"],
  mayoreo: ["mayoreo"],
  redes: ["facebook", "instagram", "redes"],
};

const topicByLabel = (norm: string) => TOPICS.find((topic) => topic.label.test(norm)) ?? null;
const topicByContent = (raw: string, norm: string) =>
  TOPICS.find((topic) => topic.content(raw, norm)) ?? null;
const topicByQuestion = (norm: string) => TOPICS.find((topic) => topic.ask.test(norm)) ?? null;

/* ------------------------------ Precios ------------------------------ */

const NUM = String.raw`\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const CURRENCY_WORD = String.raw`MXN|USD|EUR|M\.?N\.?|pesos|d[oó]lares|dlls?|euros?`;
const PRICE_SIGN = /\$|€/;
/** Un monto con algo que lo identifica como dinero: "$150", "150 pesos", "USD 20". */
const MONEY = new RegExp(
  String.raw`(?<![\p{L}\d])(MXN|USD|EUR)\s?\$?\s?(${NUM})(?![\p{L}\d])` +
    String.raw`|(US\$|\$|€)\s?(${NUM})(?:\s?(${CURRENCY_WORD})(?![\p{L}\d]))?` +
    String.raw`|(?<![\p{L}\d.,$])(${NUM})\s?(${CURRENCY_WORD}|€)(?![\p{L}\d])`,
  "giu"
);
/** "Pedicure 180": nombre y un número suelto al final. Solo cuenta dentro de una lista de precios. */
const BARE =
  /^(.*?\p{L}.*?)(?:\s*[.·…_\-–—:|]{2,}\s*|\s*[:\-–—|]\s*|\s+)(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:\.\d{1,2})?)\s*$/u;

const UNIT =
  /^\s*(c\/u|cada un[oa]|cada|por \p{L}[\p{L}\d]{1,14}|(?:el|la) (?:kilo|kg|litro|pieza|docena|hora|metro|orden|caja|par|noche|sesi[oó]n|clase)|\/\s?(?:kg|kilo|pza|pieza|hr|hora|lt|litro|m2?|mes|persona|noche|d[ií]a|sesi[oó]n|docena|unidad|pax)|kg|kilo|pzas?|lts?|hrs?|mensual(?:es)?|anual(?:es)?|semanal(?:es)?|al mes|al a[nñ]o|\+\s?iva|m[aá]s iva)(?![\p{L}\d])/iu;

const PRICE_HEADER =
  /^(nuestr[oa]s? )?(lista de precios|precios|menu|carta|tarifas|costos|catalogo|servicios y precios|precios y servicios|lista de servicios|servicios|productos|paquetes)( \d{4}| actualizad[oa]s?| vigentes?)*$/;

/** Frases que cuentan algo y mencionan un monto, pero no son un producto con su precio. */
const SENTENCE_HINT =
  /\b(hacemos|tenemos|contamos|ofrecemos|aceptamos|abrimos|cerramos|estamos|somos|enviamos|entregamos|manejamos|vendemos|realizamos|cobramos|pedimos|requerimos|solicitamos|puedes|pueden|puede|debes|deben|se cobra|se requiere|se pide|en compras|gratis|aplica|aplican|anticipo|apartado|descuento|ahorra|minimo|minima)\b/;
const BEFORE_AMOUNT_SENTENCE =
  /(mayor(es)? (a|de)|mas de|menos de|arriba de|superior(es)? a|hasta por|deposito de|saldo de|compra de|compras de|pedido de|pedidos de)$/;
/** "El corte cuesta $150": el nombre está antes del verbo. */
const NATURAL_PRICE =
  /^(?:el |la |los |las |un |una |cada |nuestro |nuestra )?(.{2,60}?) (?:cuesta|cuestan|vale|valen|sale en|salen en|tienen? (?:un )?(?:costo|precio|valor) de|est[aá]n? en|es de|son de)$/i;

/** Variantes que se entienden junto al nombre anterior: "Corte dama $180 / caballero $120". */
const VARIANT_WORD =
  /^(chic[oa]s?|median[oa]s?|grandes?|jumbo|mini|ch|m|g|xl|ni[nñ][oa]s?|adult[oa]s?|damas?|caballeros?|mujer(es)?|hombres?|sencill[oa]s?|dobles?|triple|media|medio|enter[oa]|individual|familiar|vaso|litro|medio litro|1\/2|cort[oa]|larg[oa])$/i;

/** Números que identifican algo y no son precios: "Local 12", "Mesa 4", "Talla 28". */
const ID_WORD =
  /\b(tel|tels|cel|cp|c p|no|num|numero|km|ext|int|local|piso|mesa|talla|modelo|art|articulo|codigo|sku|clave|folio|pag|pagina|sucursal|lote|manzana|ano|anos|edad|desde hace)$/;

const DISCLAIMER =
  /^(precios?|nota|notas|aplican?|vigencia|valido|validos|sujeto|sujetos|todos los|los precios|no incluye|incluye iva|iva|imagenes?|pregunta por|consulta)\b/;

const SKIP_LABEL =
  /^(nota|notas|importante|aviso|ojo|ejemplo|pd|p d|fecha|vigencia|total|subtotal|iva|nombre|negocio|empresa|razon social|rfc|giro|cliente|folio|pagina|asunto|de|para|atte|atentamente|descripcion|incluye|respuesta|r|a)$/;

type Amount = { start: number; end: number; value: number; currency: string; unit: string };
type Item = { name: string; price: string; currency: string; description: string };
/** Productos de un renglón, o solo un monto ("$150") cuando el nombre va en el renglón de arriba. */
type Parsed = { items: Item[]; amountOnly: { price: string; currency: string } | null };

function parseAmount(text: string): number | null {
  let t = text.replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(",", ".");
  const value = Number(t);
  return Number.isFinite(value) && value > 0 && value < 100_000_000 ? value : null;
}

function currencyOf(token: string | undefined): string {
  const t = (token ?? "").toLowerCase();
  if (/usd|us\$|d[oó]lar|dll/.test(t)) return "USD";
  if (/eur|€/.test(t)) return "EUR";
  return "MXN";
}

const money = (value: number) =>
  new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);

function priceText(amount: Amount, options: { from?: boolean; to?: Amount } = {}): string {
  const sign = amount.currency === "EUR" ? "€" : "$";
  const last = options.to ?? amount;
  const suffix = (last.currency !== "MXN" ? ` ${last.currency}` : "") + (last.unit ? ` ${last.unit}` : "");
  if (options.to) return `De ${sign}${money(amount.value)} a ${sign}${money(options.to.value)}${suffix}`;
  if (options.from) return `Desde ${sign}${money(amount.value)}${suffix}`;
  if (amount.unit) return `${sign}${money(amount.value)}${suffix}`;
  // Número simple: el panel le pone el formato y la moneda
  return Number.isInteger(amount.value) ? String(amount.value) : amount.value.toFixed(2);
}

function unitText(unit: string): string {
  const u = unit.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^\+|^m[aá]s iva/.test(u)) return "+ IVA";
  if (u.startsWith("/")) return `por ${u.slice(1).trim()}`;
  if (/^(kg|kilo|pzas?|lts?)$/.test(u)) return `por ${u}`;
  if (/^hrs?$/.test(u)) return "por hora";
  return u;
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

function sentenceCase(text: string): string {
  const t = text.trim();
  if (!t) return t;
  const shouting = t === t.toUpperCase() && /\p{Lu}{3}/u.test(t);
  const base = shouting ? t.toLowerCase() : t;
  return base.replace(/^([¿¡"“(]*)(\p{Ll})/u, (_match, lead: string, letter: string) => lead + letter.toUpperCase());
}

/** Quita viñetas, numeración, emojis y marcas de WhatsApp al inicio de un renglón. */
function stripLead(line: string): string {
  return line
    .replace(/^\s*(?:\d{1,2}[.)]\s+)?/, "")
    .replace(/^[^\p{L}\p{N}¿¡$€(]+/u, "")
    .trim();
}

function cleanName(text: string): { name: string; from: boolean } {
  const edge = /^[\s.·…_\-–—:|,;/*=>]+|[\s.·…_\-–—:|,;/*=>]+$/gu;
  let t = text
    .replace(/\p{Extended_Pictographic}|\uFE0F|[*_~`]/gu, " ")
    .replace(/\s{2,}/g, " ")
    .replace(edge, "")
    .replace(/^(?:y|o|e|u)\s+/i, "");
  let from = false;
  const tail = t.match(/(?:^|\s)(?:desde|a partir de|apartir de)(?:\s+s[oó]lo)?$/i);
  if (tail) {
    from = true;
    t = t.slice(0, tail.index);
  }
  t = t
    .replace(/(?:^|\s)(?:precio|costo|valor|inversi[oó]n|por s[oó]lo|a s[oó]lo|s[oó]lo|por|de|del|en)$/i, "")
    .replace(edge, "");
  return { name: t, from };
}

/** Separa "Paquete novia (peinado y maquillaje)" o "Básico: ideal para empezar" en nombre y descripción. */
function splitDescription(name: string): { name: string; description: string } {
  const paren = name.match(/^(.{2,}?)\s*\(([^()]{3,})\)$/);
  if (paren) return { name: paren[1].trim(), description: sentenceCase(paren[2]) };
  if (wordCount(name) > 6) {
    const cut = name.match(/^(.{2,50}?)(?::\s+|\s+[-–—]\s+|\.\s+|,\s+)(.{8,})$/);
    if (cut && wordCount(cut[1]) <= 6) return { name: cut[1].trim(), description: sentenceCase(cut[2]) };
  }
  return { name, description: "" };
}

function parsePriceLine(rawLine: string, allowBare: boolean): Parsed | null {
  const line = stripLead(rawLine);
  const amounts: Amount[] = [];
  for (const m of line.matchAll(MONEY)) {
    const value = parseAmount(m[2] ?? m[4] ?? m[6]);
    if (value === null) continue;
    amounts.push({
      start: m.index,
      end: m.index + m[0].length,
      value,
      currency: currencyOf(m[1] ?? m[5] ?? m[7] ?? m[3]),
      unit: "",
    });
  }
  if (amounts.length === 0) return allowBare ? parseBareLine(line) : null;
  for (const amount of amounts) {
    const unit = line.slice(amount.end).match(UNIT);
    if (!unit) continue;
    amount.end += unit[0].length;
    amount.unit = unitText(unit[1]);
  }

  const before = line.slice(0, amounts[0].start).trim();
  const beforeNorm = normalizeText(before);
  const trailing = line.slice(amounts[amounts.length - 1].end);

  // "El corte de cabello cuesta $150"
  const natural = amounts.length === 1 ? before.replace(/[\s:]+$/, "").match(NATURAL_PRICE) : null;
  if (natural) {
    const name = natural[1].replace(/^(?:precio|costo|valor)s? (?:de la |del |de los |de las |de |por )/i, "");
    if (/\p{L}{2}/u.test(name) && wordCount(name) <= 8) {
      return {
        items: [
          {
            name: sentenceCase(name),
            price: priceText(amounts[0]),
            currency: amounts[0].currency,
            description: cleanDescription(trailing),
          },
        ],
        amountOnly: null,
      };
    }
  }
  if (SENTENCE_HINT.test(beforeNorm) || BEFORE_AMOUNT_SENTENCE.test(beforeNorm) || wordCount(before) > 9) {
    return null;
  }

  // Junta los rangos: "$200 a $350" es un solo precio
  type Group = { amount: Amount; to?: Amount; nameStart: number; nameEnd: number; lead: string };
  const groups: Group[] = [];
  let cursor = 0;
  for (let i = 0; i < amounts.length; i++) {
    const amount = amounts[i];
    const next = amounts[i + 1];
    const isRange = next && /^\s*(?:-|–|—|a|al|hasta)\s*$/i.test(line.slice(amount.end, next.start));
    const lead = line.slice(cursor, amount.start).match(/^[\s,;/|·•]*/)?.[0] ?? "";
    groups.push({ amount, to: isRange ? next : undefined, nameStart: cursor, nameEnd: amount.start, lead });
    if (isRange) i++;
    cursor = (isRange ? next : amount).end;
  }

  const priceFirst = !/\p{L}/u.test(cleanName(line.slice(0, groups[0].amount.start)).name);
  const items: Item[] = [];
  let firstName = "";
  groups.forEach((group, index) => {
    const last = group.to ?? group.amount;
    const nextStart = groups[index + 1]?.amount.start ?? line.length;
    const source = priceFirst ? line.slice(last.end, nextStart) : line.slice(group.nameStart, group.nameEnd);
    const fromPrefix = /(?:^|\s)(?:desde|a partir de|apartir de)(?:\s+s[oó]lo)?[\s:]*$/i;
    const startsFrom = !priceFirst && fromPrefix.test(source);
    const columns = source
      .replace(startsFrom ? fromPrefix : /$^/, "")
      .split(COLUMN_GAP)
      .map((text) => text.trim())
      .filter((text) => /\p{L}/u.test(text));
    const first = cleanName(columns[0] ?? source);
    const cleaned = { name: first.name, from: first.from || startsFrom };
    let { name, description } = splitDescription(cleaned.name);
    if (!description && columns.length > 1) description = columns.slice(1).map((text) => sentenceCase(text)).join(", ");
    if (!priceFirst && index > 0 && firstName) {
      // "Pizza grande $150, mediana $120": la variante hereda el inicio del primer nombre
      const separate = /\s{3,}/.test(group.lead) || group.lead.includes("|");
      const words = wordCount(name);
      const firstWords = firstName.split(/\s+/);
      const isVariant = /^\p{Ll}/u.test(name) || VARIANT_WORD.test(name);
      if (!separate && isVariant && words <= 2 && firstWords.length > words) {
        name = `${firstWords.slice(0, firstWords.length - words).join(" ")} ${name}`;
      }
    }
    if (index === 0) firstName = name;
    if (!/\p{L}{2}/u.test(name) || wordCount(name) > 9 || name.length > 90) return;
    items.push({
      name: sentenceCase(name),
      price: priceText(group.amount, { from: cleaned.from, to: group.to }),
      currency: last.currency,
      description,
    });
  });

  if (items.length === 0) {
    // Solo un monto: el nombre puede venir en el renglón anterior
    const onlyAmount = groups.length === 1 && !/\p{L}{2}/u.test(cleanName(before).name) && !/\p{L}{3}/u.test(trailing);
    if (!onlyAmount) return null;
    const group = groups[0];
    return {
      items: [],
      amountOnly: {
        price: priceText(group.amount, { to: group.to, from: /desde|partir/i.test(before) }),
        currency: (group.to ?? group.amount).currency,
      },
    };
  }
  if (!priceFirst) {
    const extra = cleanDescription(trailing);
    const target = items[items.length - 1];
    if (extra && !target.description) target.description = extra;
  }
  return { items, amountOnly: null };
}

const COLUMN_GAP = /\s{3,}|\s*\|\s*/;
const BARE_NUMBER = /^(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:\.\d{1,2})?)$/;

/** Renglón sin signo de pesos: celdas separadas por espacios anchos, cada número cierra un producto. */
function parseBareLine(line: string): Parsed | null {
  const items: Item[] = [];
  const add = (texts: string[], value: number) => {
    const cleaned = cleanName(texts[0] ?? "");
    const { name, description } = splitDescription(cleaned.name);
    const norm = normalizeText(name);
    const isYear = Number.isInteger(value) && value >= 1900 && value <= 2100;
    if (!/\p{L}{2}/u.test(name) || wordCount(name) > 9 || ID_WORD.test(norm) || /\b\d+x\d*$/.test(norm)) return;
    if (isYear && (cleaned.from || /\b(en|ano|anos|fundad\w*|establecid\w*|temporada|edicion)$/.test(norm))) return;
    const amount: Amount = { start: 0, end: 0, value, currency: "MXN", unit: "" };
    const extra = texts.slice(1).map((text) => sentenceCase(text.trim())).filter(Boolean).join(", ");
    items.push({
      name: sentenceCase(name),
      price: priceText(amount, { from: cleaned.from }),
      currency: "MXN",
      description: description || extra,
    });
  };
  let pending: string[] = [];
  for (const cell of line.split(COLUMN_GAP).map((text) => text.trim()).filter(Boolean)) {
    const value = BARE_NUMBER.test(cell) ? parseAmount(cell) : null;
    if (value === null) pending.push(cell);
    else {
      if (pending.length > 0) add(pending, value);
      pending = [];
    }
  }
  // La última celda puede traer su número pegado: "Pedicure 180"
  const last = pending.length > 0 ? pending[pending.length - 1].match(BARE) : null;
  const lastValue = last ? parseAmount(last[2]) : null;
  if (last && lastValue !== null) add([...pending.slice(0, -1), last[1]], lastValue);
  return items.length > 0 ? { items, amountOnly: null } : null;
}

function cleanDescription(text: string): string {
  const t = text
    .replace(/^[\s.·…_\-–—:|,;/*()]+|[\s\-–—:|,;/*(]+$/gu, "")
    .replace(/\)$/, "")
    .replace(/^(?:e|y|que)\s+/i, "");
  return wordCount(t) >= 2 && /\p{L}{3}/u.test(t) ? sentenceCase(t) : "";
}

/** Un número suelto al final no es precio si el renglón habla de horarios, direcciones o teléfonos. */
function bareIsNotPrice(raw: string, norm: string): boolean {
  if (DAY.test(norm) || TIME_RAW.test(raw) || TIME_NORM.test(norm)) return true;
  if (ADDRESS_WORD.test(norm) || PHONE.test(raw) || EMAIL.test(raw) || /%|https?:|www\.|\d{7,}/i.test(raw)) return true;
  return topicByContent(raw, norm) !== null || topicByLabel(norm.replace(/[\d\s]+$/, "")) !== null;
}

/** Encabezado de una tabla: "Servicio    Descripción    Precio". */
const TABLE_HEAD =
  /^(servicios?|productos?|conceptos?|descripcion|articulos?|precios?|costos?|importe|cantidad|cant|tarifas?|detalles?|nombre|item|clave|codigo|unidad|p u|pu|total|presentacion|tamano|medida|duracion|tiempo)$/;
function isTableHead(line: string): boolean {
  const cells = line.split(COLUMN_GAP).map((cell) => normalizeText(cell)).filter(Boolean);
  return cells.length >= 2 && cells.every((cell) => TABLE_HEAD.test(cell));
}

/* ------------------------------- Texto ------------------------------- */

const ABBREVIATION =
  /(?:^|[\s(])(?:av|avda|col|tel|tels|cel|no|num|núm|c\.?p|esq|blvd|calz|fracc|int|ext|sr|sra|srta|dr|dra|lic|ing|prof|hrs|hr|a\.?m|p\.?m|etc|aprox|pza|pzas|depto|edif|mz|lt|km|loc|ote|pte|nte|sn|s\.?a|c\.?v|m\.?n)$/i;

function splitSentences(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?]+["”)]?\s+(?=[\p{Lu}¿¡])/gu)) {
    if (m[0].startsWith(".") && ABBREVIATION.test(text.slice(start, m.index))) continue;
    const end = m.index + m[0].length;
    parts.push(text.slice(start, end).trim());
    start = end;
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean).flatMap((part) => {
    const clauses = part.split(/\s+[-–—·•|]\s+/).filter(Boolean);
    const topics = clauses.map((clause) => topicByContent(clause, normalizeText(clause)));
    const distinct = new Set(topics.filter(Boolean)).size;
    return clauses.length > 1 && distinct > 1 && clauses.every((clause) => wordCount(clause) >= 3) ? clauses : [part];
  });
}

function matchQuestion(raw: string): { question: string; rest: string } | null {
  const line = stripLead(raw).replace(/^(?:P|Pregunta|Q)\s*[:.]\s*/i, "");
  const m = line.match(/^(¿?[^?¿]{4,140}\?)\s*(.*)$/u);
  if (!m || !/\p{L}{3}/u.test(m[1])) return null;
  return { question: m[1].trim(), rest: m[2].replace(/^[-–—\s]*(?:R|Respuesta|A)\s*[:.]\s*/i, "").trim() };
}

type Label = { label: string; norm: string; content: string };

function matchLabel(raw: string): Label | null {
  const m = stripLead(raw).match(/^([\p{L}][\p{L}\p{M} ./&()'-]{0,38}?)[*_]*\s*:[*_]*\s*(.*)$/u);
  if (!m || m[2].startsWith("//")) return null;
  const label = m[1].replace(/[*_]/g, "").trim();
  const norm = normalizeText(label);
  if (!norm || wordCount(norm) > 5 || DAY.test(norm)) return null;
  return { label, norm, content: m[2].replace(/^[*_\s]+/, "").trim() };
}

function prepare(input: string): string[] {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/\t/g, "    ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .split("\n")
    .map((line) => line.trim())
    .map((line) => (/^[\s\-–—=_*·.•~#]{0,}$/.test(line) ? "" : line))
    .slice(0, 3000);
}

/* ----------------------------- Extracción ----------------------------- */

type Mode =
  | { kind: "topic"; topic: Topic; lines: string[]; open: boolean }
  | { kind: "qa"; lines: string[]; open: boolean }
  | { kind: "label"; lines: string[]; open: boolean };

export function extractFromText(input: string): Extraction {
  const lines = prepare(input);
  const norms = lines.map((line) => normalizeText(line));
  const count = lines.length;

  // 1. Renglones que son precios. Los que solo traen un número al final ("Pedicure 180")
  //    cuentan únicamente dentro de una lista de precios, para no confundir direcciones o teléfonos.
  const withMoney = lines.map((line) => (line ? parsePriceLine(line, false) : null));
  const hasMoney = lines.map((line) => line.search(MONEY) >= 0);
  const withBare = lines.map((line, i) =>
    line && !hasMoney[i] && !bareIsNotPrice(line, norms[i]) ? parsePriceLine(line, true) : null
  );
  const isPriceHeader = (i: number) => {
    const text = normalizeText(stripLead(lines[i]).replace(/:\s*$/, ""));
    return (wordCount(text) <= 5 && PRICE_HEADER.test(text)) || isTableHead(lines[i]);
  };
  const priceAt: (Parsed | null)[] = [...withMoney];
  const candidate = (i: number) => Boolean(withMoney[i] || withBare[i]);
  const blocks: number[][] = [];
  let block: number[] = [];
  for (let i = 0; i < count; i++) {
    if (lines[i]) {
      block.push(i);
      continue;
    }
    // Un renglón vacío entre dos precios no corta la lista (tablas con renglones espaciados)
    const joins = i > 0 && i + 1 < count && candidate(i - 1) && candidate(i + 1);
    if (!joins && block.length > 0) {
      blocks.push(block);
      block = [];
    }
  }
  if (block.length > 0) blocks.push(block);
  let headerBefore = false;
  for (const group of blocks) {
    const strong = group.filter((k) => withMoney[k]).length;
    const bare = group.filter((k) => withBare[k]);
    const header = headerBefore || group.some(isPriceHeader);
    if (strong > 0 || header || bare.length >= 3) bare.forEach((k) => (priceAt[k] = withBare[k]));
    headerBefore = group.length <= 2 && group.every(isPriceHeader);
  }
  const nextText = (i: number) => {
    for (let k = i + 1; k < count && k <= i + 2; k++) if (lines[k]) return k;
    return -1;
  };

  const prices: ProposedPrice[] = [];
  const fragments = new Map<string, string[]>();
  const qas: { question: string; lines: string[] }[] = [];
  const labels: { label: string; lines: string[] }[] = [];
  const unused: string[] = [];

  let mode: Mode | null = null;
  let skippedBlank = false;
  let category: string[] = []; // una por columna: "TACOS      BEBIDAS"
  let categoryFresh = false; // recién leída: todavía no trae productos debajo
  let lastProduct: ProposedPrice | null = null;
  let lastProductLine = -5;
  let pendingName: { text: string; line: number } | null = null;

  const openTopic = (topic: Topic, open: boolean, first?: string) => {
    const list = fragments.get(topic.id) ?? [];
    fragments.set(topic.id, list);
    if (first) list.push(first);
    mode = { kind: "topic", topic, lines: list, open };
    skippedBlank = false;
  };

  for (let i = 0; i < count; i++) {
    const raw = lines[i];
    const norm = norms[i];
    if (!raw) {
      // Un renglón vacío cierra lo que se estaba juntando, salvo justo después de un encabezado
      const current = mode as Mode | null;
      if (current && current.open && current.lines.length === 0 && !skippedBlank) skippedBlank = true;
      else mode = null;
      if (!categoryFresh) category = [];
      categoryFresh = false;
      lastProduct = null;
      pendingName = null;
      continue;
    }

    const question = matchQuestion(raw);
    const label = question ? null : matchLabel(raw);
    const labelTopic = label ? topicByLabel(label.norm) : null;
    const labelIsPrices = label ? !label.content && PRICE_HEADER.test(label.norm) : false;
    const bareHeader = !question && !label && wordCount(norm) <= 5 && !/[.!?]$/.test(raw);
    const headerTopic = bareHeader ? topicByLabel(normalizeText(stripLead(raw))) : null;
    const headerIsPrices = bareHeader && isPriceHeader(i);
    const price = priceAt[i];
    const isProduct = price !== null && price.items.length > 0;

    // 2. ¿Sigue siendo parte de lo que se venía juntando?
    const current = mode as Mode | null;
    if (current) {
      const newSection = Boolean(question || labelTopic || labelIsPrices || headerTopic || headerIsPrices);
      let belongs: boolean;
      if (newSection) belongs = false;
      else if (label && /^(respuesta|r|a)$/.test(label.norm) && current.kind === "qa") belongs = true;
      else if (current.kind === "qa") belongs = !(isProduct && current.lines.length > 0);
      else if (current.open) {
        const amountsFit = current.kind === "label" || current.topic.allowsAmounts || current.lines.length === 0;
        belongs = !(isProduct && hasMoney[i] && !amountsFit);
      } else if (label || price) belongs = false;
      else if (current.kind === "topic") {
        const own = topicByContent(raw, norm);
        belongs =
          own === current.topic ||
          (!own &&
            (/^\p{Ll}/u.test(raw) ||
              (current.topic.id === "horario" && (DAY.test(norm) || hasTime(raw, norm)))));
      } else belongs = /^\p{Ll}/u.test(raw);

      if (belongs) {
        const answerLabel = label && /^(respuesta|r|a)$/.test(label.norm) ? label.content : raw;
        if (answerLabel) current.lines.push(answerLabel);
        continue;
      }
      mode = null;
    }

    // 3. Empieza algo nuevo
    if (question) {
      const qa = { question: question.question, lines: question.rest ? [question.rest] : [] };
      qas.push(qa);
      mode = { kind: "qa", lines: qa.lines, open: true };
      skippedBlank = false;
      lastProduct = null;
      continue;
    }
    if (labelIsPrices || headerIsPrices) {
      category = [];
      lastProduct = null;
      continue;
    }
    if (label && labelTopic) {
      const parts = splitSentences(label.content);
      const others = parts.slice(1).filter((part) => {
        const own = topicByContent(part, normalizeText(part));
        return own !== null && own !== labelTopic;
      });
      others.forEach((part) => openTopic(topicByContent(part, normalizeText(part))!, false, part));
      const kept = parts.filter((part) => !others.includes(part)).join(" ");
      openTopic(labelTopic, !label.content, kept || undefined);
      lastProduct = null;
      continue;
    }
    if (headerTopic) {
      openTopic(headerTopic, true);
      lastProduct = null;
      continue;
    }

    if (price) {
      if (price.amountOnly) {
        if (pendingName && pendingName.line === i - 1) {
          if (unused[unused.length - 1] === pendingName.text) unused.pop();
          const product: ProposedPrice = {
            name: sentenceCase(cleanName(pendingName.text).name),
            ...price.amountOnly,
            description: "",
            keywords: category.length === 1 ? category[0] : "",
          };
          prices.push(product);
          lastProduct = product;
          lastProductLine = i;
        } else unused.push(raw);
        pendingName = null;
        continue;
      }
      price.items.forEach((item, column) => {
        const own = category.length === price.items.length ? category[column] : "";
        const product: ProposedPrice = { ...item, keywords: category.length === 1 ? category[0] : own };
        prices.push(product);
        lastProduct = product;
      });
      categoryFresh = false;
      lastProductLine = i;
      pendingName = null;
      continue;
    }

    if (label) {
      const byContent = label.content ? topicByContent(label.content, normalizeText(label.content)) : null;
      if (byContent) {
        openTopic(byContent, false, label.content);
        continue;
      }
      const next = nextText(i);
      if (!label.content && next >= 0 && priceAt[next]?.items.length) {
        category = [categoryWords(label.label)].filter(Boolean);
        categoryFresh = true;
        continue;
      }
      if (!SKIP_LABEL.test(label.norm) && (wordCount(label.content) >= 2 || label.content.length >= 8 || !label.content)) {
        const entry = { label: label.label, lines: label.content ? [label.content] : [] };
        labels.push(entry);
        mode = { kind: "label", lines: entry.lines, open: !label.content };
        skippedBlank = false;
        continue;
      }
      unused.push(raw);
      continue;
    }

    // 4. Texto libre: cada frase puede hablar de un tema distinto
    const sentences = splitSentences(raw);
    const leftovers: string[] = [];
    for (const sentence of sentences) {
      const topic = topicByContent(sentence, normalizeText(sentence));
      const priced = topic || sentences.length === 1 ? null : parsePriceLine(sentence, false);
      if (topic) openTopic(topic, false, sentence);
      else if (priced?.items.length) priced.items.forEach((item) => prices.push({ ...item, keywords: "" }));
      else leftovers.push(sentence);
    }
    if (leftovers.length < sentences.length) {
      unused.push(...leftovers);
      lastProduct = null;
      continue;
    }

    const next = nextText(i);
    const headerCells = raw.split(COLUMN_GAP).filter((cell) => /\p{L}/u.test(cell));
    const short = headerCells.every((cell) => wordCount(cell) <= 5) && !/[.!?,;]$/.test(raw);
    if (short && !DISCLAIMER.test(norm) && next >= 0 && priceAt[next]?.items.length) {
      category = headerCells.map((cell) => categoryWords(cell)).filter(Boolean); // "BEBIDAS", "Cortes"
      categoryFresh = true;
      lastProduct = null;
      continue;
    }
    if (
      lastProduct &&
      i - lastProductLine <= 2 &&
      wordCount(raw) >= 2 &&
      raw.length <= 220 &&
      !DISCLAIMER.test(norm) &&
      !(raw === raw.toUpperCase() && wordCount(raw) <= 4)
    ) {
      const text = sentenceCase(stripLead(raw));
      lastProduct.description = lastProduct.description ? `${lastProduct.description} ${text}` : text;
      if (i - lastProductLine === 2) lastProduct = null;
      continue;
    }
    if (wordCount(raw) <= 8 && !/[.!?]$/.test(raw)) pendingName = { text: raw, line: i };
    unused.push(raw);
  }

  // 5. Arma las respuestas
  const faqs: ProposedFaq[] = [];
  const owned = new Set<string>();
  const unique = (list: string[]) => Array.from(new Set(list.map((line) => line.trim()).filter(Boolean)));
  const clip = (text: string) => (text.length > MAX_ANSWER ? `${text.slice(0, MAX_ANSWER - 1)}…` : text);

  for (const topic of TOPICS) {
    const found = unique(fragments.get(topic.id) ?? []).map((line) =>
      sentenceCase(line.replace(/^(?:\p{Extended_Pictographic}|\uFE0F|\s)+/u, ""))
    );
    if (found.join("").replace(/\P{L}/gu, "").length < 3 && !/\d{3}/.test(found.join(""))) continue;
    owned.add(topic.id);
    faqs.push({
      question: topic.question,
      keywords: topic.keywords,
      answer: clip(`${topic.title}\n${found.join("\n")}`),
      priority: topic.priority,
      topic: topic.id,
    });
  }

  for (const qa of qas) {
    const body = unique(qa.lines);
    if (body.length === 0) {
      unused.push(qa.question);
      continue;
    }
    const question = sentenceCase(qa.question.startsWith("¿") ? qa.question : `¿${qa.question}`);
    const asked = normalizeText(question);
    const topic = topicByQuestion(asked);
    const isOwner = topic !== null && topic.general.test(asked) && !owned.has(topic.id);
    const own = suggestKeywords(question);
    const words = isOwner ? mergeWords(topic.keywords, own) : own;
    if (words.length === 0) {
      // No hay con qué reconocer la pregunta: al menos se aprovecha lo que dice la respuesta
      for (const line of body) {
        const byContent = topicByContent(line, normalizeText(line));
        if (byContent && !owned.has(byContent.id)) {
          owned.add(byContent.id);
          faqs.push({
            question: byContent.question,
            keywords: byContent.keywords,
            answer: clip(`${byContent.title}\n${sentenceCase(line)}`),
            priority: byContent.priority,
            topic: byContent.id,
          });
        } else unused.push(line);
      }
      continue;
    }
    if (isOwner) owned.add(topic.id);
    faqs.push({
      question,
      keywords: words.join(", "),
      answer: clip(body.map((line) => sentenceCase(line)).join("\n")),
      priority: isOwner ? topic.priority : 4,
      topic: isOwner ? topic.id : null,
    });
  }

  for (const entry of labels) {
    const body = unique(entry.lines);
    const title = sentenceCase(entry.label);
    const suggested = suggestKeywords(entry.label);
    const words =
      suggested.length > 0
        ? suggested
        : normalizeText(entry.label)
            .split(" ")
            .filter((word) => word.length >= 3);
    if (body.length === 0 || words.length === 0) {
      unused.push(`${entry.label}: ${body.join(" ")}`.trim());
      continue;
    }
    faqs.push({
      question: title,
      keywords: words.join(", "),
      answer: clip(`*${title}:*\n${body.map((line) => sentenceCase(line)).join("\n")}`),
      priority: 3,
      topic: null,
    });
  }

  // 6. Limpia los productos repetidos
  const seen = new Set<string>();
  const products = prices.filter((product) => {
    const key = `${normalizeText(product.name)}|${product.price}`;
    if (!product.name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    prices: products.slice(0, MAX_PRICES),
    faqs: faqs.slice(0, MAX_FAQS),
    unused: unique(unused).slice(0, 40),
  };
}

/** "BEBIDAS FRÍAS" -> "bebidas, frias": sirve para pedir toda la categoría. */
function categoryWords(text: string): string {
  const words = normalizeText(stripLead(text))
    .split(" ")
    .filter((word) => word.length >= 3 && !/^(los|las|del|con|para|por|nuestr[oa]s?)$/.test(word));
  return PRICE_HEADER.test(words.join(" ")) ? "" : words.join(", ");
}

function mergeWords(base: string, extra: string[]): string[] {
  const words = base.split(",").map((word) => word.trim()).filter(Boolean);
  for (const word of extra) if (!words.includes(word)) words.push(word);
  return words.slice(0, 14);
}
