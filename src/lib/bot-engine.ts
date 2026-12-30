// Decide qué contesta el bot a cada mensaje. Es lógica pura, sin base de datos ni
// WhatsApp, para que "Probar" y el bot real contesten exactamente lo mismo.
import { formatPrice } from "@/lib/format";

export type ReplySource =
  | "price" // un producto en concreto
  | "price_list" // varios productos o la lista completa
  | "faq" // una respuesta guardada
  | "greeting" // saludo, con el mensaje de bienvenida
  | "human" // pidió hablar con una persona
  | "default" // no supo contestar
  | "silent"; // no hacía falta contestar ("ok", "jaja", un emoji)

export type BotReply = {
  text: string | null;
  source: ReplySource;
  matchId: number | null;
  matchTitle: string | null;
};

export type EngineFaq = {
  id: number;
  question: string;
  keywords: string;
  answer: string;
  priority: number | null;
  active: boolean | null;
};

export type EnginePrice = {
  id: number;
  name: string;
  description: string | null;
  price: string;
  currency: string | null;
  keywords: string | null;
  productCode: string | null;
  active: boolean | null;
};

export type EngineData = {
  faqs: EngineFaq[];
  prices: EnginePrice[];
  config: { welcome_message: string; default_reply: string; human_reply: string };
};

const MAX_LIST = 15;

/* ------------------------------ Texto ------------------------------ */

/** Minúsculas, sin acentos ni signos. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ABBREVIATIONS: Record<string, string> = {
  info: "informacion",
  ubi: "ubicacion",
  dir: "direccion",
  tel: "telefono",
  cel: "telefono",
  hrs: "horas",
  porfa: "favor",
  porfis: "favor",
  xfa: "favor",
  whats: "whatsapp",
  wsp: "whatsapp",
  q: "que",
  k: "que",
  x: "por",
};

/**
 * Clave para comparar palabras. Iguala plurales ("envíos" y "envío") y las faltas
 * de ortografía que suenan igual ("presio", "orario", "hubicacion").
 */
function keyOf(word: string): string {
  let w = ABBREVIATIONS[word] ?? word;
  if (w.length >= 4 && w.endsWith("s")) w = w.slice(0, -1);
  if (w.length >= 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w
    .replace(/ch/g, "C")
    .replace(/ll/g, "y")
    .replace(/qu(?=[ei])/g, "k")
    .replace(/gu(?=[ei])/g, "G")
    .replace(/g(?=[ei])/g, "j")
    .replace(/c(?=[ei])/g, "s")
    .replace(/[cq]/g, "k")
    .replace(/z/g, "s")
    .replace(/v/g, "b")
    .replace(/h/g, "")
    .replace(/([^r\d])\1+/g, "$1");
}

function keysOf(text: string): string[] {
  return normalizeText(text).split(" ").map(keyOf).filter(Boolean);
}

const keySet = (words: string) => new Set(words.split(/\s+/).filter(Boolean).map(keyOf));

const FILLER = keySet(`a al algo algun alguna aqui asi aun cada como con cual cuales cuando cuanta
  cuantas cuanto cuantos da dan dar de del desde donde dos e el ella ellos en entre era es esa esas ese
  eso esos esta estan estar estas este esto estos estoy fue gustaria ha hace hacen hacer hacia han hasta hay
  interesa ir la las le les lo los mas me mi mis muy nada necesito ni no nos nosotros o os otra otro para pero
  podria podrian poder por porque pueda puede pueden puedo pues que queda quedan quien quiero quisiera saber
  se ser seria si sin sobre solo son soy su sus tambien te tendra tendran tener tengo ti tiene tienen todo
  todos tu tus un una unas uno unos usted ustedes va van veo ver vez y ya yo busco dame deme dime digame
  dice pasa pasame pasas manda mandame mandar ahi eh pueda sea alguno algunas entonces ahora hoy`);

const GREETING = keySet(`hola holi hello hi hey buenas buenos buen dia dias tarde tardes noche noches
  saludo saludos disculpa disculpe disculpen oye oiga oigan tal`);

const COURTESY = keySet(`gracias favor porfavor mucho muchas muchisimas amable ok okay oki okey vale bien
  perfecto listo excelente genial super sale claro entendido enterado dale simon amigo amiga joven senor
  senora senorita estimado estimada bonito lindo igualmente`);

// Palabras que dicen poco por sí solas: ceden ante cualquier coincidencia más clara
const GENERIC = keySet(`informacion informe informes ayuda ayudar menu opcion opciones duda dudas pregunta
  preguntas consulta numero dato datos detalle detalles tienda negocio sucursal oficina empresa`);

const PRICE = keySet(`precio precios costo costos cuesta cuestan costaria costarian valor tarifa tarifas
  cotizar cotizacion cotizame cobra cobran cobras cobrarian barato barata baratos baratas economico
  economica caro presupuesto`);

const DURATION = keySet("tarda tardan tardaria tiempo dura duran demora demoran falta faltan mide miden pesa pesan");

const CATALOG = keySet("catalogo producto productos servicio servicios venden vendes ofrecen ofreces manejan lista");

const HUMAN = keySet("asesor asesora humano humana agente representante ejecutivo ejecutiva operador operadora");
const TALK = keySet("hablar platicar comunicar comunicarme comunica atienda atender atiende contactar conteste llamen");
const PERSON = keySet("persona alguien encargado encargada dueno duena gerente vendedor vendedora");

// Verbos que aparecen en cualquier pregunta ("¿aceptan...?", "¿manejan...?"): como palabra
// clave harían que "¿Aceptan tarjeta?" también contestara "¿aceptan transferencia?"
const WEAK_VERB = keySet(`acepta aceptan aceptas maneja manejan manejas ofrece ofrecen ofreces cuenta cuentan
  brindan realiza realizan incluye incluyen trabaja trabajan usan utilizan requiere requieren ocupan existe
  existen disponible disponibles dan llevan traen ponen`);

const isLaugh = (key: string) => /^(ja|je|ji|jo)+j?$/.test(key);
const isSocial = (key: string) => GREETING.has(key) || COURTESY.has(key) || isLaugh(key);
const isContent = (key: string) => key.length >= 2 && !FILLER.has(key) && !isSocial(key);

/** Quita lo que no forma parte de la pregunta: "soy Valentina", "gracias por la información". */
function withoutSmallTalk(text: string): string {
  return text
    .split(/[\n.,;:!?¿¡]+/)
    .map((part) =>
      normalizeText(part)
        .replace(/\bgracias por\b.*$/, "gracias")
        .replace(/\b(soy|me llamo|mi nombre es)( \w+){1,3}/, "")
    )
    .join(" ");
}

function hasSequence(words: string[], phrase: string[]): boolean {
  return words.some((_, i) => phrase.every((key, j) => words[i + j] === key));
}

/** Palabras clave separadas por coma, sin repetidas. Cada una puede ser una frase. */
function phrasesOf(keywords: string | null): string[][] {
  const unique = new Map<string, string[]>();
  for (const item of (keywords ?? "").split(/[,\n]/)) {
    const keys = keysOf(item);
    if (keys.length === 0 || (keys.length === 1 && keys[0].length < 2)) continue;
    unique.set(keys.join(" "), keys);
  }
  return Array.from(unique.values());
}

/* ----------------------------- Respuestas ----------------------------- */

type FaqMatch = { faq: EngineFaq; score: number; strong: boolean };

function matchFaq(words: string[], faqs: EngineFaq[]): FaqMatch | null {
  const present = new Set(words);
  const content = words.filter(isContent);
  const unexplained = content.filter((key) => !GENERIC.has(key));
  let best: FaqMatch | null = null;

  for (const faq of faqs) {
    let score = 0;
    let strong = false;

    for (const phrase of phrasesOf(faq.keywords)) {
      if (phrase.length > 1) {
        if (!hasSequence(words, phrase)) continue;
        score += 4;
        strong = strong || phrase.some(isContent);
      } else if (present.has(phrase[0])) {
        const key = phrase[0];
        if (GENERIC.has(key)) score += 2;
        else if (isContent(key)) {
          score += 3;
          strong = true;
        } else if (unexplained.length === 0) {
          // "donde" o "gracias" solo cuentan si el mensaje no pregunta otra cosa
          score += 1;
        }
      }
    }

    // El título también ayuda, por si faltó agregar alguna palabra clave
    const title = new Set(keysOf(faq.question).filter((key) => isContent(key) && !GENERIC.has(key)));
    const hits = unexplained.filter((key) => title.has(key)).length;
    const coversMessage = hits > 0 && hits / unexplained.length >= 0.6;
    if (score === 0 && !coversMessage) continue;
    score += hits * 0.5;
    strong = strong || coversMessage;

    const wins =
      !best ||
      score > best.score ||
      (score === best.score && (faq.priority ?? 0) > (best.faq.priority ?? 0));
    if (wins) best = { faq, score, strong };
  }
  return best;
}

/* ------------------------------ Productos ------------------------------ */

function nameKeys(product: EnginePrice): string[] {
  const keys = Array.from(new Set(keysOf(product.name)));
  const content = keys.filter(isContent);
  return content.length > 0 ? content : keys;
}

function countBy(lists: string[][]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const list of lists) for (const key of list) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

/** Productos que mejor coinciden cuando preguntan por un precio. Si empatan, van todos. */
function productsForPrice(words: string[], rawWords: Set<string>, products: EnginePrice[]): EnginePrice[] {
  const present = new Set(words);
  const terms = products.map((product) => {
    const weights = new Map<string, number>();
    for (const key of nameKeys(product)) weights.set(key, 1);
    for (const phrase of phrasesOf(product.keywords)) {
      const term = phrase.join(" ");
      if (!weights.has(term)) weights.set(term, 0.9);
    }
    return weights;
  });
  const frequency = countBy(terms.map((weights) => Array.from(weights.keys())));

  const scores = products.map((product, i) => {
    let score = 0;
    terms[i].forEach((weight, term) => {
      const phrase = term.split(" ");
      const matches = phrase.length > 1 ? hasSequence(words, phrase) : present.has(term);
      // Una palabra que comparten varios productos ("paquete") distingue menos
      if (matches) score += weight / (frequency.get(term) ?? 1);
    });
    const code = normalizeText(product.productCode ?? "");
    if (code.length >= 2 && !FILLER.has(keyOf(code)) && rawWords.has(code)) score += 1;
    return score;
  });

  const top = Math.max(0, ...scores);
  if (top === 0) return [];
  return products.filter((_, i) => scores[i] >= top - 0.15);
}

/** Productos mencionados por su nombre, aunque no pregunten el precio. */
function productsByName(words: string[], products: EnginePrice[]): EnginePrice[] {
  const present = new Set(words);
  const names = products.map(nameKeys);
  const frequency = countBy(names);

  const mentioned = products.filter((_, i) => {
    const own = names[i].filter((key) => frequency.get(key) === 1);
    const needed = own.length > 0 ? own : names[i];
    return needed.length > 0 && needed.every((key) => present.has(key));
  });
  if (mentioned.length > 0) return mentioned;

  // "¿tienen pasteles?" cuando hay "Pastel de chocolate" y "Pastel de vainilla"
  const content = words.filter((key) => isContent(key) && !GENERIC.has(key));
  if (content.length === 0) return [];
  return products.filter((_, i) => content.every((key) => names[i].includes(key)));
}

function asksForPrice(words: string[], rawWords: Set<string>): boolean {
  if (words.some((key) => PRICE.has(key))) return true;
  const howMuch = rawWords.has("cuanto") || rawWords.has("quanto");
  return howMuch && !words.some((key) => DURATION.has(key)); // "¿cuánto tarda?" no es precio
}

function asksForPerson(words: string[]): boolean {
  if (words.some((key) => HUMAN.has(key))) return true;
  return words.some((key) => TALK.has(key)) && words.some((key) => PERSON.has(key));
}

/* ------------------------------ Mensajes ------------------------------ */

export function productMessage(product: Pick<EnginePrice, "name" | "description" | "price" | "currency">): string {
  const lines = [`💵 *${product.name}*`];
  if (product.description?.trim()) lines.push(product.description.trim());
  lines.push(`Precio: *${formatPrice(product.price, product.currency)}*`);
  return lines.join("\n");
}

export function priceListMessage(products: EnginePrice[], isFullList: boolean): string {
  const shown = products.slice(0, MAX_LIST);
  // Con pocos productos cabe la descripción; con muchos basta el precio y piden el detalle por número
  const detailed = shown.length <= 6 && shown.some((product) => product.description?.trim());
  const items = shown.map((product, i) => {
    const line = `${i + 1}. *${product.name}*: ${formatPrice(product.price, product.currency)}`;
    return detailed && product.description?.trim() ? `${line}\n${product.description.trim()}` : line;
  });
  const extra = products.length - shown.length;
  return [
    isFullList ? "📋 *Nuestra lista de precios:*" : "📋 *Esto es lo que tenemos:*",
    "",
    items.join(detailed ? "\n\n" : "\n"),
    ...(extra > 0 ? ["", `Y ${extra} más. Escribe el nombre del que buscas.`] : []),
    "",
    "Responde con el número o el nombre del que te interese.",
  ].join("\n");
}

/** Opciones numeradas del último mensaje del bot: "2. *Paquete Premium*: $2,999" -> 2: "Paquete Premium" */
function optionsIn(message: string | null | undefined): Map<number, string> {
  const options = new Map<number, string>();
  for (const line of (message ?? "").split("\n")) {
    const match = line.match(/^\s*(\d{1,2})[.)]\s+(.+)$/);
    if (!match) continue;
    const bold = match[2].match(/\*([^*]+)\*/);
    options.set(Number(match[1]), (bold ? bold[1] : match[2]).trim());
  }
  return options;
}

/** Si contestan a una lista con "2" o "la individual", devuelve la opción elegida. */
function chosenOption(words: string[], previous: string | null | undefined): string | null {
  const options = optionsIn(previous);
  if (options.size === 0) return null;

  const meaning = words.filter((key) => !FILLER.has(key) && !isSocial(key));
  const number = meaning.filter((key) => !GENERIC.has(key));
  if (number.length === 1 && /^\d{1,2}$/.test(number[0])) return options.get(Number(number[0])) ?? null;

  const content = meaning.filter((key) => key.length >= 2);
  if (content.length === 0) return null;
  const hits = Array.from(options.values()).filter((option) => {
    const keys = keysOf(option);
    return content.every((key) => keys.includes(key));
  });
  return hits.length === 1 ? hits[0] : null;
}

/* ------------------------------ Decisión ------------------------------ */

/**
 * Elige la respuesta para un mensaje.
 * `previous` es el último mensaje que mandó el bot en ese chat: permite entender
 * respuestas cortas como "2" después de enviar una lista.
 */
export function answer(text: string, data: EngineData, previous?: string | null): BotReply {
  const faqs = data.faqs
    .filter((faq) => faq.active !== false)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.id - b.id);
  const products = data.prices.filter((price) => price.active !== false);

  const fromFaq = (faq: EngineFaq): BotReply => ({
    text: faq.answer,
    source: "faq",
    matchId: faq.id,
    matchTitle: faq.question,
  });
  const fromProducts = (found: EnginePrice[]): BotReply =>
    found.length === 1
      ? { text: productMessage(found[0]), source: "price", matchId: found[0].id, matchTitle: found[0].name }
      : {
          text: priceListMessage(found, found.length === products.length),
          source: "price_list",
          matchId: null,
          matchTitle: null,
        };
  const plain = (source: ReplySource, message: string | null): BotReply => ({
    text: message?.trim() || null,
    source,
    matchId: null,
    matchTitle: null,
  });

  const resolve = (message: string): BotReply => {
    const clean = withoutSmallTalk(message);
    const rawWords = new Set(clean.split(" ").filter(Boolean));
    const all = keysOf(clean);
    const words = all.filter((key) => !isSocial(key)); // sin saludos ni cortesías
    const isGreeting = all.some((key) => GREETING.has(key)) || /\bcomo (estas?|estan|andas)\b/.test(clean);

    if (asksForPerson(words)) return plain("human", data.config.human_reply);

    const faq = matchFaq(words, faqs);

    if (asksForPrice(words, rawWords)) {
      const found = productsForPrice(words, rawWords, products);
      if (found.length > 0) return fromProducts(found);
      if (faq?.strong) return fromFaq(faq.faq); // "¿cuánto cuesta el envío?"
      if (products.length > 0) return fromProducts(products);
    }

    if (faq?.strong) return fromFaq(faq.faq);
    const named = productsByName(words, products);
    if (named.length > 0) return fromProducts(named);
    if (faq) return fromFaq(faq.faq);
    if (products.length > 0 && words.some((key) => CATALOG.has(key))) return fromProducts(products);

    // Sin pregunta: solo un saludo, un "gracias" o un "ok"
    if (!words.some(isContent) && !words.some((key) => /^\d+$/.test(key))) {
      const social = matchFaq(all, faqs);
      if (social) return fromFaq(social.faq);
      if (isGreeting) return plain("greeting", data.config.welcome_message);
      if (!message.includes("?")) return plain("silent", null);
    }
    return plain("default", data.config.default_reply);
  };

  const option = chosenOption(keysOf(text), previous);
  if (option) {
    const product = products.find((item) => normalizeText(item.name) === normalizeText(option));
    return product ? fromProducts([product]) : resolve(option);
  }
  return resolve(text);
}

/** Palabras clave tal como las compara el bot (sin acentos, plurales ni faltas de ortografía). */
export function keywordKeys(keywords: string | null): Set<string> {
  return new Set(phrasesOf(keywords).map((phrase) => phrase.join(" ")));
}

/** Palabras clave sugeridas a partir de una pregunta: "¿Tienen estacionamiento?" -> ["estacionamiento"] */
export function suggestKeywords(question: string): string[] {
  const seen = new Set<string>();
  return normalizeText(question)
    .split(" ")
    .filter((word) => {
      const key = keyOf(word);
      if (word.length < 4 || !isContent(key) || GENERIC.has(key) || seen.has(key)) return false;
      // "cuesta", "productos" o "asesor" ya significan otra cosa para el bot: como palabra
      // clave harían que esta respuesta le gane a la lista de precios o al aviso de asesor
      if ([PRICE, CATALOG, DURATION, HUMAN, TALK, PERSON, WEAK_VERB].some((set) => set.has(key))) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
}
