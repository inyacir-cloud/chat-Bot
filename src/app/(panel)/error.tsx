"use client";

import { Button } from "@/components/ui";

export default function PanelError({ reset }: { reset: () => void }) {
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div>
        <h1 className="display text-2xl">No se pudo cargar esta página</h1>
        <p className="mt-2 text-soft">Puede ser una falla momentánea. Tus datos no se perdieron.</p>
        <Button className="mt-6" onClick={reset}>
          Intentar de nuevo
        </Button>
      </div>
    </div>
  );
}
