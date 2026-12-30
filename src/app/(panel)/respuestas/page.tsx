import type { Metadata } from "next";
import { FaqsView } from "@/components/panel/faqs";
import { WithTester } from "@/components/panel/tester";
import { listFaqs } from "@/lib/panel-data";

export const metadata: Metadata = { title: "Respuestas" };

export default async function FaqsPage() {
  const faqs = await listFaqs();
  const questions = faqs.filter((faq) => faq.active !== false && faq.question.includes("?"));
  return (
    <WithTester prompts={["Hola", ...questions.slice(0, 5).map((faq) => faq.question), "Asesor"]}>
      <FaqsView faqs={faqs} />
    </WithTester>
  );
}
