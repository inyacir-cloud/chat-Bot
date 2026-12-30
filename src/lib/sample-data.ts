// Datos de ejemplo para empezar. El panel los marca hasta que se editan, para que
// el bot no mande a clientes reales un precio o un horario inventado.

type SampleFaq = {
  question: string;
  keywords: string;
  answer: string;
  priority: number;
  /** Trae datos del negocio (horario, dirección...) que hay que cambiar por los reales. */
  review: boolean;
};

export const SAMPLE_FAQS: SampleFaq[] = [
  {
    question: "¿Cuál es su horario de atención?",
    keywords: "horario, horas, hora, abren, abierto, cierran, atienden",
    answer:
      "🕐 *Horario de atención:*\nLunes a Viernes: 9:00 AM - 7:00 PM\nSábados: 10:00 AM - 3:00 PM\nDomingos: Cerrado",
    priority: 5,
    review: true,
  },
  {
    question: "¿Dónde están ubicados?",
    keywords: "ubicacion, direccion, donde, ubicados, encuentran, local, maps",
    answer:
      "📍 *Ubicación:*\nEstamos en el centro de la ciudad.\nPara enviarte la ubicación exacta por favor comunícate con un asesor.",
    priority: 4,
    review: true,
  },
  {
    question: "¿Hacen envíos?",
    keywords: "envio, envios, entrega, entregan, paqueteria, envian, domicilio",
    answer:
      "📦 *Envíos:*\nSí, realizamos envíos a todo el país. El costo depende de tu ubicación y el peso del pedido. Envíos locales el mismo día, envíos nacionales de 2 a 5 días hábiles.",
    priority: 4,
    review: true,
  },
  {
    question: "¿Qué métodos de pago aceptan?",
    keywords: "pago, metodos, pagar, tarjeta, transferencia, efectivo, oxxo, paypal",
    answer:
      "💳 *Métodos de pago:*\n• Efectivo\n• Transferencia bancaria (SPEI)\n• Tarjetas de débito/crédito\n• Depósito en OXXO\n• PayPal",
    priority: 3,
    review: true,
  },
  {
    question: "Saludo inicial",
    keywords: "hola, buenos dias, buenas tardes, buenas noches, hey, saludos",
    answer:
      "¡Hola! 👋 Bienvenido, soy el asistente virtual.\n\nPuedo ayudarte con:\n• Información sobre precios 💵\n• Horarios de atención 🕐\n• Ubicación 📍\n• Envíos y entregas 📦\n• Métodos de pago 💳\n\n¿En qué te puedo ayudar?",
    priority: 10,
    review: false,
  },
  {
    question: "Necesito ayuda / Menú",
    keywords: "ayuda, opciones, menu, informacion, informes",
    answer:
      "📋 *Menú de opciones:*\n\n1. Escribe *precios* para ver nuestra lista\n2. Escribe *horario* para horarios\n3. Escribe *ubicación* para la dirección\n4. Escribe *envíos* para información de entregas\n5. Escribe *pago* para métodos de pago\n\nO describe tu consulta y te ayudo.",
    priority: 8,
    review: false,
  },
  {
    question: "Agradecimiento",
    keywords: "gracias, ok, vale, bien",
    answer:
      "¡De nada! 😊 Si tienes otra duda, estoy aquí para ayudarte. ¡Que tengas un excelente día!",
    priority: 2,
    review: false,
  },
  {
    question: "¿Cuál es el número de contacto?",
    keywords: "telefono, numero, contacto, llamar, whatsapp",
    answer:
      "📞 *Contáctanos:*\nPor este mismo WhatsApp nos puedes escribir. Si prefieres llamar, solicita el número a un asesor.",
    priority: 3,
    review: false,
  },
];

export const SAMPLE_PRICES = [
  {
    productCode: "BAS",
    name: "Paquete Básico",
    description: "Ideal para empezar. Incluye 1 producto y soporte por email.",
    price: "499",
    currency: "MXN",
    keywords: "basico, inicial, economico, pequeno",
  },
  {
    productCode: "STD",
    name: "Paquete Estándar",
    description:
      "El más popular. Incluye 5 productos, soporte WhatsApp y entrega gratis zona centro.",
    price: "1,299",
    currency: "MXN",
    keywords: "estandar, standard, popular, intermedio",
  },
  {
    productCode: "PRE",
    name: "Paquete Premium",
    description: "Todo incluido. Productos ilimitados, soporte 24/7, entrega prioritaria.",
    price: "2,999",
    currency: "MXN",
    keywords: "premium, completo, ilimitado, maximo, mejor, top",
  },
  {
    productCode: "CON",
    name: "Consulta individual",
    description: "Asesoría personalizada de 30 minutos por videollamada.",
    price: "350",
    currency: "MXN",
    keywords: "consulta, asesoria, individual, videollamada",
  },
  {
    productCode: "MEN",
    name: "Membresía mensual",
    description: "Acceso a todos los beneficios por un mes. Renovable.",
    price: "799",
    currency: "MXN",
    keywords: "mensual, membresia, mes, suscripcion",
  },
];

export function isSampleFaq(faq: { question: string; answer: string }): boolean {
  return SAMPLE_FAQS.some(
    (sample) => sample.review && sample.question === faq.question && sample.answer === faq.answer
  );
}

/** Respuesta de ejemplo que nadie ha editado todavía (aunque no traiga datos por revisar). */
export function isUntouchedSampleFaq(faq: { question: string; answer: string }): boolean {
  return SAMPLE_FAQS.some((sample) => sample.question === faq.question && sample.answer === faq.answer);
}

export function isSamplePrice(item: {
  name: string;
  price: string;
  description: string | null;
}): boolean {
  return SAMPLE_PRICES.some(
    (sample) =>
      sample.name === item.name &&
      sample.price === item.price &&
      sample.description === item.description
  );
}
