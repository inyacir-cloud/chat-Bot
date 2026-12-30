"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CirclePlay,
  House,
  MessageSquareReply,
  MessagesSquare,
  Settings,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { BotFace } from "@/components/bot-face";
import { EditorsProvider } from "@/components/panel/editors";
import { StatusDot, StatusProvider, describeStatus, useStatus } from "@/components/panel/status";
import { TesterProvider } from "@/components/panel/tester";
import { ToastProvider } from "@/components/toast";
import { Switch, cx } from "@/components/ui";
import { formatPhone } from "@/lib/format";
import type { PanelStatus } from "@/lib/panel-status";

type NavItem = { href: string; label: string; icon: LucideIcon };

const SECTIONS: NavItem[] = [
  { href: "/", label: "Inicio", icon: House },
  { href: "/chats", label: "Chats", icon: MessagesSquare },
  { href: "/respuestas", label: "Respuestas", icon: MessageSquareReply },
  { href: "/precios", label: "Precios", icon: Tag },
  { href: "/probar", label: "Probar", icon: CirclePlay },
];
const SETTINGS: NavItem = { href: "/ajustes", label: "Ajustes", icon: Settings };

const isActive = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname.startsWith(href);

export function PanelShell({ initial, children }: { initial: PanelStatus; children: ReactNode }) {
  return (
    <ToastProvider>
      <StatusProvider initial={initial}>
        <EditorsProvider>
          <TesterProvider>
            <Frame>{children}</Frame>
          </TesterProvider>
        </EditorsProvider>
      </StatusProvider>
    </ToastProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { offline } = useStatus();
  // Con un chat abierto en el teléfono, toda la pantalla es para el chat
  const inChat = pathname.startsWith("/chats/");

  return (
    <div className="flex h-dvh flex-col lg:flex-row">
      <a
        href="#contenido"
        className="sr-only z-50 rounded-lg bg-paper px-4 py-2 font-semibold focus:not-sr-only focus:absolute focus:top-3 focus:left-3"
      >
        Saltar al contenido
      </a>
      <Sidebar pathname={pathname} />
      {!inChat && <MobileBar pathname={pathname} />}
      <main id="contenido" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col outline-none">
        {offline && (
          <p role="status" className="bg-sun px-4 py-2 text-center font-medium">
            Se perdió la conexión con el panel. Reintentando…
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </main>
      {!inChat && <BottomNav pathname={pathname} />}
    </div>
  );
}

/* ----------------------------- Computadora ----------------------------- */

function Sidebar({ pathname }: { pathname: string }) {
  const { data } = useStatus();
  const { mood } = describeStatus(data);
  return (
    <aside className="hidden w-62 shrink-0 flex-col bg-pine text-white lg:flex [&_:focus-visible]:outline-live">
      <div className="flex items-center gap-3 px-5 pt-6 pb-6">
        <BotFace mood={mood} className="size-11 text-mint" />
        <div className="min-w-0">
          <p className="truncate leading-tight font-semibold">{data.botName}</p>
          <p className="text-[0.9375rem] text-white/75">Bot de WhatsApp</p>
        </div>
      </div>
      <nav aria-label="Secciones" className="space-y-1 px-3">
        {[...SECTIONS, SETTINGS].map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={isActive(pathname, href) ? "page" : undefined}
            className="flex h-10 items-center gap-3 rounded-lg px-3 font-medium text-white/80 transition-colors hover:bg-white/8 hover:text-white aria-[current=page]:bg-pine-light aria-[current=page]:text-white"
          >
            <Icon className="size-[1.125rem]" aria-hidden="true" />
            {label}
            {href === "/chats" && data.attention > 0 && (
              <span className="ml-auto rounded-full bg-sun px-2 text-sm font-bold text-ink">
                {data.attention}
                <span className="sr-only"> esperando a una persona</span>
              </span>
            )}
          </Link>
        ))}
      </nav>
      <ConnectionCard />
    </aside>
  );
}

function ConnectionCard() {
  const { data, setPaused } = useStatus();
  const { label, tone } = describeStatus(data);
  const linked = data.status === "connected";
  return (
    <div className="m-3 mt-auto rounded-xl bg-pine-light px-4 py-3.5">
      <div className="flex min-h-6 items-center gap-2.5">
        <StatusDot tone={tone} />
        <p className="font-semibold">{label}</p>
        {linked && (
          <Switch
            onDark
            className="ml-auto"
            label="Respuestas automáticas"
            checked={!data.paused}
            onChange={(on) => void setPaused(!on)}
          />
        )}
      </div>
      {data.phone && <p className="mt-1 text-[0.9375rem] text-white/80">{formatPhone(data.phone)}</p>}
      {tone === "off" && (
        <Link
          href="/"
          className="mt-3 flex h-10 items-center justify-center rounded-lg bg-mint font-semibold text-pine hover:bg-white"
        >
          {data.hasSession ? "Volver a conectar" : "Vincular WhatsApp"}
        </Link>
      )}
    </div>
  );
}

/* ------------------------------- Teléfono ------------------------------- */

function MobileBar({ pathname }: { pathname: string }) {
  const { data } = useStatus();
  const { label, tone, mood } = describeStatus(data);
  const Icon = SETTINGS.icon;
  return (
    <header className="flex h-15 shrink-0 items-center gap-3 bg-pine pr-2 pl-4 text-white lg:hidden">
      <BotFace mood={mood} className="size-9 text-mint" />
      <div className="min-w-0 flex-1">
        <p className="truncate leading-tight font-semibold">{data.botName}</p>
        <p className="flex items-center gap-1.5 text-[0.9375rem] leading-tight text-white/85">
          <StatusDot tone={tone} />
          {label}
        </p>
      </div>
      <Link
        href={SETTINGS.href}
        aria-label={SETTINGS.label}
        aria-current={isActive(pathname, SETTINGS.href) ? "page" : undefined}
        className="grid size-11 place-items-center rounded-lg text-white/90 aria-[current=page]:bg-pine-light"
      >
        <Icon className="size-[1.375rem]" aria-hidden="true" />
      </Link>
    </header>
  );
}

function BottomNav({ pathname }: { pathname: string }) {
  const { data } = useStatus();
  return (
    <nav
      aria-label="Secciones"
      className="grid shrink-0 grid-cols-5 border-t border-line bg-paper px-1 pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {SECTIONS.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "flex flex-col items-center gap-0.5 pt-2 pb-2 text-[0.8125rem]",
              active ? "font-semibold text-pine" : "font-medium text-soft"
            )}
          >
            <span
              className={cx(
                "relative grid h-8 w-14 place-items-center rounded-full transition-colors",
                active && "bg-mint"
              )}
            >
              <Icon className="size-[1.375rem]" aria-hidden="true" />
              {href === "/chats" && data.attention > 0 && (
                <span className="absolute -top-0.5 right-1.5 min-w-5 rounded-full bg-sun px-1 text-center text-[0.8125rem] font-bold text-ink">
                  {data.attention}
                  <span className="sr-only"> esperando a una persona</span>
                </span>
              )}
            </span>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
