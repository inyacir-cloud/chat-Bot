"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Mood } from "@/components/bot-face";
import { usePolling } from "@/components/hooks";
import { useToast } from "@/components/toast";
import { cx } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import type { PanelStatus } from "@/lib/panel-status";

type Tone = "live" | "paused" | "busy" | "off";

export function describeStatus(data: PanelStatus): { label: string; tone: Tone; mood: Mood } {
  switch (data.status) {
    case "connected":
      return data.paused
        ? { label: "En pausa", tone: "paused", mood: "asleep" }
        : { label: "Contestando", tone: "live", mood: "awake" };
    case "connecting":
      return data.hasSession
        ? { label: "Conectando", tone: "busy", mood: "busy" }
        : { label: "Sin vincular", tone: "off", mood: "busy" };
    case "linking":
      return { label: "Vinculando", tone: "busy", mood: "busy" };
    case "reconnecting":
      return { label: "Reconectando", tone: "busy", mood: "busy" };
    case "error":
      return { label: data.hasSession ? "Sin conexión" : "Sin vincular", tone: "off", mood: "asleep" };
    case "qr_ready":
      return { label: "Sin vincular", tone: "off", mood: "awake" };
    default:
      return { label: "Sin vincular", tone: "off", mood: "asleep" };
  }
}

export function StatusDot({ tone }: { tone: Tone }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "size-2.5 shrink-0 rounded-full",
        tone === "live" && "bg-live",
        tone === "paused" && "bg-sun",
        tone === "busy" && "animate-pulse bg-sun",
        tone === "off" && "bg-white/45"
      )}
    />
  );
}

type StatusApi = {
  data: PanelStatus;
  offline: boolean;
  refresh: () => Promise<void>;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  setPaused: (paused: boolean) => Promise<void>;
};

const StatusContext = createContext<StatusApi | null>(null);

export function useStatus(): StatusApi {
  const value = useContext(StatusContext);
  if (!value) throw new Error("useStatus se usa dentro de StatusProvider");
  return value;
}

const SETTLED = ["connected", "stopped", "expired", "error"];

export function StatusProvider({ initial, children }: { initial: PanelStatus; children: ReactNode }) {
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  const notify = useToast();

  const refresh = useCallback(async () => {
    try {
      setData(await api<PanelStatus>("/api/whatsapp/status"));
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  // Más seguido mientras se espera algo (el código, la vinculación, el servidor)
  usePolling(() => void refresh(), offline || !SETTLED.includes(data.status) ? 2000 : 6000);

  const connect = useCallback(async () => {
    setData((now) => ({ ...now, status: "connecting", error: null }));
    try {
      setData(await api<PanelStatus>("/api/whatsapp/connect", { method: "POST" }));
    } catch (err) {
      setData((now) => ({ ...now, status: "error", error: errorText(err) }));
    }
  }, []);

  const disconnect = useCallback(async () => {
    try {
      setData(await api<PanelStatus>("/api/whatsapp/logout", { method: "POST" }));
    } catch (err) {
      notify(errorText(err), { error: true });
    }
  }, [notify]);

  const setPaused = useCallback(
    async (paused: boolean) => {
      setData((now) => ({ ...now, paused }));
      try {
        await api("/api/config", { method: "POST", body: { bot_paused: paused ? "1" : "0" } });
      } catch (err) {
        setData((now) => ({ ...now, paused: !paused }));
        notify(errorText(err), { error: true });
      }
    },
    [notify]
  );

  const value = useMemo(
    () => ({ data, offline, refresh, connect, disconnect, setPaused }),
    [data, offline, refresh, connect, disconnect, setPaused]
  );
  return <StatusContext value={value}>{children}</StatusContext>;
}
