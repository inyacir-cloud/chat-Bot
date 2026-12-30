/** Llama a la API del panel. Si algo falla, lanza un error con un mensaje listo para mostrar. */
export async function api<T = { ok: true }>(
  url: string,
  options: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown } = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? "GET",
      cache: "no-store",
      headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new Error("No hay conexión con el panel. Revisa tu internet e intenta de nuevo.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    throw new Error(data?.error ?? "El panel no pudo completar la acción. Intenta de nuevo.");
  }
  return data as T;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "El panel no pudo completar la acción. Intenta de nuevo.";
}

export function chatHref(key: string): string {
  return `/chats/${encodeURIComponent(key)}`;
}
