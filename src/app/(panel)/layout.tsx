import type { ReactNode } from "react";
import { PanelShell } from "@/components/panel/shell";
import { getPanelStatus } from "@/lib/panel-status";

// Todo el panel muestra datos en vivo: nada se genera al compilar
export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  return <PanelShell initial={await getPanelStatus()}>{children}</PanelShell>;
}
