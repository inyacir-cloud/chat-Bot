// Ajustes del bot que se guardan en la tabla bot_config, con sus valores iniciales.

export const CONFIG_DEFAULTS = {
  bot_name: "Asistente Virtual",
  welcome_message:
    "¡Hola! 👋 Soy el asistente virtual. Puedo ayudarte con:\n\n📋 Preguntas frecuentes\n💵 Información de precios\n\nEscríbeme tu duda y te ayudo. Si prefieres hablar con una persona, escribe *asesor*.",
  default_reply:
    "¡Hola! 👋 Gracias por tu mensaje. No entendí bien tu consulta. ¿Podrías escribirla de otra forma? Escribe *ayuda* para ver las opciones, *precios* para ver la lista o *asesor* para hablar con una persona.",
  human_reply:
    "Claro, le aviso a una persona del equipo. Te contesta por este mismo chat en cuanto pueda. 🙌",
  bot_paused: "0",
  // Segundos que el bot espera antes de contestar, mostrando "escribiendo…" en WhatsApp
  reply_delay: "3",
};

export const REPLY_DELAY_MIN = 0;
export const REPLY_DELAY_MAX = 30;

/** Segundos de espera válidos: entre 0 y 30. Con un valor raro se usa el inicial. */
export function parseReplyDelay(value: string | undefined): number {
  const seconds = Math.round(Number(value));
  if (!Number.isFinite(seconds)) return Number(CONFIG_DEFAULTS.reply_delay);
  return Math.min(REPLY_DELAY_MAX, Math.max(REPLY_DELAY_MIN, seconds));
}

export type BotConfig = typeof CONFIG_DEFAULTS;
export type ConfigKey = keyof BotConfig;

export const CONFIG_KEYS = Object.keys(CONFIG_DEFAULTS) as ConfigKey[];
