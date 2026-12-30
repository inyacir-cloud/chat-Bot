import type { Metadata } from "next";
import { Tester } from "@/components/panel/tester";
import { listFaqs, listPrices } from "@/lib/panel-data";

export const metadata: Metadata = { title: "Probar" };

export default async function TesterPage() {
  const [faqs, prices] = await Promise.all([listFaqs(), listPrices()]);
  const product = prices.find((price) => price.active !== false);
  const questions = faqs.filter((faq) => faq.active !== false && faq.question.includes("?"));
  return (
    <div className="mx-auto h-full w-full max-w-3xl border-line lg:border-x">
      <Tester
        heading="h1"
        prompts={[
          "Hola",
          "Precios",
          ...(product ? [`Precio de ${product.name.toLowerCase()}`] : []),
          ...questions.slice(0, 4).map((faq) => faq.question),
          "Asesor",
        ]}
      />
    </div>
  );
}
