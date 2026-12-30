import type { Metadata } from "next";
import { ImportView } from "@/components/panel/importer";

export const metadata: Metadata = { title: "Cargar información" };

export default function ImportPage() {
  return <ImportView />;
}
