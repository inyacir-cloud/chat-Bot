// Utilidades cortas para las rutas de la API.
import { NextResponse } from "next/server";

export function ok(data: object = {}) {
  return NextResponse.json({ ok: true, ...data });
}

export function fail(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Texto recortado, o undefined si no vino en la petición. */
export function textField(value: unknown, max = 5000): string | undefined {
  return typeof value === "string" ? value.trim().slice(0, max) : undefined;
}

export function boolField(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function idParam(req: Request): number {
  const id = Number(new URL(req.url).searchParams.get("id"));
  return Number.isInteger(id) && id > 0 ? id : 0;
}

/** Quita los campos que no vinieron, para actualizar solo lo que cambió. */
export function defined<T extends object>(values: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined)
  ) as Partial<T>;
}
