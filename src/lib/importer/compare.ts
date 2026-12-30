// Compara lo que se leyó con lo que el bot ya tiene guardado, para no duplicar nada:
// un producto que ya existe se actualiza y un tema que ya tiene respuesta se reemplaza.
import type { Faq, Price } from "@/db/schema";
import { keywordKeys, normalizeText } from "@/lib/bot-engine";
import { TOPIC_ANCHORS, type Extraction, type ProposedFaq, type ProposedPrice } from "@/lib/importer/extract";
import { isSamplePrice, isUntouchedSampleFaq } from "@/lib/sample-data";

export type PriceProposal = ProposedPrice & {
  /** Producto guardado con el mismo nombre: se le cambia el precio en vez de crear otro. */
  existing: { id: number; price: string; currency: string } | null;
};

export type FaqProposal = ProposedFaq & {
  /** Respuesta guardada que ya cubre este tema. `sample` indica que es un ejemplo sin editar. */
  existing: { id: number; question: string; sample: boolean } | null;
};

export type Proposal = {
  prices: PriceProposal[];
  faqs: FaqProposal[];
  /** Cosas leídas que ya estaban guardadas exactamente igual. */
  unchanged: { prices: number; faqs: number };
  /** Productos de ejemplo que siguen en la lista y no aparecen en lo que se leyó. */
  samplePrices: number;
};

const samePrice = (a: string, b: string) => a.replace(/[$,\s]/g, "").toLowerCase() === b.replace(/[$,\s]/g, "").toLowerCase();

export function compareWithExisting(found: Extraction, faqs: Faq[], prices: Price[]): Proposal {
  const unchanged = { prices: 0, faqs: 0 };

  const priceByName = new Map(prices.map((item) => [normalizeText(item.name), item]));
  const matchedPrices = new Set<number>();
  const priceProposals: PriceProposal[] = [];
  for (const item of found.prices) {
    const current = priceByName.get(normalizeText(item.name));
    if (!current || matchedPrices.has(current.id)) {
      priceProposals.push({ ...item, existing: null });
      continue;
    }
    matchedPrices.add(current.id);
    const currency = current.currency ?? "MXN";
    if (samePrice(current.price, item.price) && currency === item.currency) unchanged.prices++;
    else priceProposals.push({ ...item, existing: { id: current.id, price: current.price, currency } });
  }

  const faqKeys = faqs.map((faq) => ({ faq, keys: keywordKeys(faq.keywords), sample: isUntouchedSampleFaq(faq) }));
  const claimed = new Set<number>();
  const faqProposals: FaqProposal[] = [];
  for (const item of found.faqs) {
    const anchors = item.topic ? Array.from(keywordKeys((TOPIC_ANCHORS[item.topic] ?? []).join(","))) : [];
    const sameQuestion = normalizeText(item.question);
    const candidates = faqKeys.filter(
      ({ faq, keys }) =>
        !claimed.has(faq.id) &&
        (normalizeText(faq.question) === sameQuestion || anchors.some((anchor) => keys.has(anchor)))
    );
    // Entre varias, primero la de ejemplo: es la que más conviene reemplazar
    const match = candidates.find((candidate) => candidate.sample) ?? candidates[0];
    if (!match) {
      faqProposals.push({ ...item, existing: null });
      continue;
    }
    claimed.add(match.faq.id);
    if (match.faq.answer.trim() === item.answer.trim()) unchanged.faqs++;
    else {
      faqProposals.push({
        ...item,
        existing: { id: match.faq.id, question: match.faq.question, sample: match.sample },
      });
    }
  }

  return {
    prices: priceProposals,
    faqs: faqProposals,
    unchanged,
    samplePrices: prices.filter((item) => isSamplePrice(item) && !matchedPrices.has(item.id)).length,
  };
}
