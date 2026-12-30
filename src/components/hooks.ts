"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from "react";

/** Estado local que se reinicia cuando el servidor manda datos nuevos. */
export function useSyncedState<T>(value: T): [T, Dispatch<SetStateAction<T>>] {
  const [source, setSource] = useState(value);
  const [state, setState] = useState(value);
  if (source !== value) {
    setSource(value);
    setState(value);
  }
  return [state, setState];
}

/** Repite una consulta mientras la pestaña esté a la vista. */
export function usePolling(run: () => void, every: number) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    const timer = setInterval(tick, every);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [every]);
}

// Largo del historial cuando la app cargó por primera vez en esta pestaña.
// Así "Volver" sabe si debe regresar a una página interna ya visitada o, si
// abrieron el enlace directo, llevar a Inicio sin sacar a la persona de la app.
const firstLoadLength = typeof window === "undefined" ? 0 : window.history.length;

export function canGoBackInApp(): boolean {
  return firstLoadLength > 0 && window.history.length > firstLoadLength;
}

const noSubscription = () => () => {};

/** false en el servidor y true en el navegador: para horas, que dependen de la zona horaria. */
export function useInBrowser(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false
  );
}
