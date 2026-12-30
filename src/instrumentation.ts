// Se ejecuta una vez al arrancar el servidor: si WhatsApp ya estaba vinculado,
// el bot vuelve a contestar sin que nadie tenga que abrir el panel.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { resumeSession } = await import("@/lib/whatsapp");
  resumeSession();
}
