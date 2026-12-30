"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useSyncedState } from "@/components/hooks";
import { useEditors } from "@/components/panel/editors";
import { SearchBox } from "@/components/panel/search-box";
import { useToast } from "@/components/toast";
import { Button, EmptyState, IconButton, PageHeader, Pill, Switch, buttonClass, cx, inputClass } from "@/components/ui";
import type { Price } from "@/db/schema";
import { normalizeText } from "@/lib/bot-engine";
import { api, errorText } from "@/lib/client";
import { formatPrice, splitPrice } from "@/lib/format";
import { isSamplePrice } from "@/lib/sample-data";

export function PricesView({ prices }: { prices: Price[] }) {
  const [items, setItems] = useSyncedState(prices);
  const [search, setSearch] = useState("");
  const [seeding, setSeeding] = useState(false);
  const { openPrice } = useEditors();
  const notify = useToast();
  const router = useRouter();

  const query = normalizeText(search);
  const shown = items.filter((item) =>
    normalizeText(`${item.name} ${item.description ?? ""} ${item.keywords ?? ""} ${item.productCode ?? ""}`).includes(query)
  );

  /** Cambia un producto al momento y lo regresa como estaba si no se pudo guardar. */
  const change = async (item: Price, values: Partial<Price>): Promise<boolean> => {
    const set = (next: Partial<Price>) =>
      setItems((list) => list.map((other) => (other.id === item.id ? { ...other, ...next } : other)));
    set(values);
    try {
      await api("/api/prices", { method: "PUT", body: { id: item.id, ...values } });
      return true;
    } catch (err) {
      set(item);
      notify(errorText(err), { error: true });
      return false;
    }
  };

  const changePrice = async (item: Price, price: string) => {
    if (!(await change(item, { price }))) return;
    notify(`${item.name} ahora cuesta ${formatPrice(price, item.currency)}.`, {
      action: { label: "Deshacer", run: () => void change(item, { price: item.price }) },
    });
  };

  const restore = async (item: Price) => {
    try {
      await api("/api/prices", { method: "POST", body: item });
      router.refresh();
    } catch (err) {
      notify(errorText(err), { error: true });
    }
  };

  const remove = async (item: Price) => {
    setItems((list) => list.filter((other) => other.id !== item.id));
    try {
      await api(`/api/prices?id=${item.id}`, { method: "DELETE" });
      notify(`Se eliminó “${item.name}”.`, { action: { label: "Deshacer", run: () => void restore(item) } });
    } catch (err) {
      notify(errorText(err), { error: true });
    }
    router.refresh();
  };

  const loadSamples = async () => {
    setSeeding(true);
    try {
      await api("/api/seed", { method: "POST", body: { what: "prices" } });
      router.refresh();
    } catch (err) {
      notify(errorText(err), { error: true });
    } finally {
      setSeeding(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Precios"
        action={
          items.length > 0 && (
            <Button onClick={() => openPrice()}>
              <Plus className="size-4.5" aria-hidden="true" />
              <span>
                Nuevo<span className="max-sm:sr-only"> producto</span>
              </span>
            </Button>
          )
        }
      >
        El bot usa esta lista cuando le preguntan cuánto cuesta algo. Toca un precio para cambiarlo.{" "}
        {items.length > 0 && (
          <Link href="/ajustes/importar" className="font-semibold text-leaf hover:underline">
            Cargar desde un archivo
          </Link>
        )}
      </PageHeader>

      {items.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="Tu lista de precios está vacía"
            actions={
              <>
                <Button onClick={() => openPrice()}>Agregar un producto</Button>
                <Link href="/ajustes/importar" className={buttonClass({ variant: "secondary" })}>
                  Cargar desde un archivo
                </Link>
                <Button variant="secondary" busy={seeding} onClick={() => void loadSamples()}>
                  Empezar con ejemplos
                </Button>
              </>
            }
          >
            Agrega lo que vendes para que el bot pueda dar precios.
          </EmptyState>
        </div>
      ) : (
        <>
          <SearchBox value={search} onChange={setSearch} label="Buscar producto" className="mt-6" />
          {shown.length === 0 ? (
            <p className="mt-6 text-soft">Ningún producto coincide con “{search}”.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line rounded-2xl bg-paper">
              {shown.map((item) => (
                <PriceRow
                  key={item.id}
                  item={item}
                  onEdit={() => openPrice(item)}
                  onToggle={(active) => void change(item, { active })}
                  onPrice={(price) => void changePrice(item, price)}
                  onRemove={() => void remove(item)}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function PriceRow({
  item,
  onEdit,
  onToggle,
  onPrice,
  onRemove,
}: {
  item: Price;
  onEdit: () => void;
  onToggle: (active: boolean) => void;
  onPrice: (price: string) => void;
  onRemove: () => void;
}) {
  const active = item.active !== false;
  return (
    <li className="px-5 py-4">
      <div className={cx("flex items-center gap-3 transition-opacity", !active && "opacity-55")}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-[1.0625rem] leading-snug font-semibold">{item.name}</h2>
          {isSamplePrice(item) && <Pill>Ejemplo</Pill>}
        </div>
        {/* línea de puntos hasta el precio, como en una carta */}
        <span aria-hidden="true" className="mt-2 flex-1 border-b-2 border-dotted border-line max-sm:invisible" />
        <EditablePrice item={item} onSave={onPrice} />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-6 gap-y-1">
        <p className={cx("min-w-48 flex-1 text-soft transition-opacity", !active && "opacity-55")}>
          {item.description}
        </p>
        <div className="flex items-center gap-1 max-sm:w-full">
          <Switch label={`Mostrar “${item.name}”`} checked={active} onChange={onToggle} />
          <span className="mr-auto ml-1.5 min-w-15 text-[0.9375rem] text-soft">{active ? "Activo" : "Apagado"}</span>
          <IconButton label={`Editar “${item.name}”`} onClick={onEdit}>
            <Pencil className="size-4.5" aria-hidden="true" />
          </IconButton>
          <IconButton label={`Eliminar “${item.name}”`} onClick={onRemove} className="hover:text-brick">
            <Trash2 className="size-4.5" aria-hidden="true" />
          </IconButton>
        </div>
      </div>
    </li>
  );
}

function EditablePrice({ item, onSave }: { item: Price; onSave: (price: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const { amount, unit } = splitPrice(item.price, item.currency);

  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => {
          cancelled.current = false;
          setDraft(item.price);
        }}
        aria-label={`Cambiar el precio de ${item.name}: ${amount} ${unit ?? ""}`}
        title="Cambiar precio"
        className="-mr-2 flex shrink-0 items-baseline gap-1.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-mint"
      >
        <span className="display text-[1.375rem] leading-none tabular-nums">{amount}</span>
        {unit && <span className="text-[0.9375rem] text-soft">{unit}</span>}
      </button>
    );
  }

  const commit = () => {
    if (cancelled.current) return;
    cancelled.current = true; // Enter y salir del campo no deben guardar dos veces
    const next = draft.trim();
    setDraft(null);
    if (next && next !== item.price) onSave(next);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <input
        autoFocus
        value={draft}
        maxLength={50}
        inputMode={unit ? "decimal" : "text"}
        aria-label={`Precio de ${item.name}`}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          cancelled.current = true;
          setDraft(null);
        }}
        className={cx(inputClass, "h-10 w-32 text-right text-lg font-semibold tabular-nums")}
      />
    </form>
  );
}
