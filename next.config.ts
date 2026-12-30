import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Paquetes que corren exclusivamente en Node.js y que no deben ser
  // empaquetados por el bundler (Turbopack o Webpack).
  serverExternalPackages: [
    "@whiskeysockets/baileys",
    "@whiskeysockets/libsignal",
    "pino",
    "qrcode",
    "sharp",
    "jimp",
    "better-sqlite3",
    "@hapi/boom",
    "pg",
    "tesseract.js",
    "unpdf",
  ],
  // Configuración de Turbopack (Next.js 16+)
  turbopack: {
    rules: {},
  },
};

export default nextConfig;
