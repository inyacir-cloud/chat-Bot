import type { Metadata } from "next";
import { PricesView } from "@/components/panel/prices";
import { WithTester } from "@/components/panel/tester";
import { listPrices } from "@/lib/panel-data";

export const metadata: Metadata = { title: "Precios" };

export default async function PricesPage() {
  const prices = await listPrices();
  const active = prices.filter((price) => price.active !== false).slice(0, 4);
  return (
    <WithTester prompts={["Precios", ...active.map((price) => `Precio de ${price.name.toLowerCase()}`)]}>
      <PricesView prices={prices} />
    </WithTester>
  );
}
