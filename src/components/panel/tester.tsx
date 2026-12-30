"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { SendHorizontal } from "lucide-react";
import { BotFace } from "@/components/bot-face";
import { useEditors } from "@/components/panel/editors";
import { useToast } from "@/components/toast";
import { Button } from "@/components/ui";
import { Bubble, WaText } from "@/components/wa-text";
import type { BotReply } from "@/lib/bot-engine";
import { api, errorText } from "@/lib/client";

type Entry =
  | { id: number; from: "you"; text: string }
  | { id: number; from: "bot"; reply: BotReply; question: string };

type TesterApi = {
  log: Entry[];
  asking: boolean;
  ask: (text: string) => Promise<void>;
  clear: () => void;
};

const TesterContext = createContext<TesterApi | null>(null);

function useTester(): TesterApi {
  const value = useContext(TesterContext);
  if (!value) throw new Error("useTester se usa dentro de TesterProvider");
  return value;
}

/** La conversación de prueba se conserva al cambiar de sección. */
export function TesterProvider({ children }: { children: ReactNode }) {
  const [log, setLog] = useState<Entry[]>([]);
  const [asking, setAsking] = useState(false);
  const lastId = useRef(0);
  const lastBotText = useRef<string | null>(null);
  const notify = useToast();

  const ask = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question) return;
      const asked: Entry = { id: ++lastId.current, from: "you", text: question };
      setLog((list) => [...list, asked]);
      setAsking(true);
      try {
        const { reply } = await api<{ reply: BotReply }>("/api/chat/simulate", {
          method: "POST",
          body: { text: question, previous: lastBotText.current },
        });
        if (reply.text) lastBotText.current = reply.text;
        const answered: Entry = { id: ++lastId.current, from: "bot", reply, question };
        setLog((list) => [...list, answered]);
      } catch (err) {
        notify(errorText(err), { error: true });
      } finally {
        setAsking(false);
      }
    },
    [notify]
  );

  const clear = useCallback(() => {
    setLog([]);
    lastBotText.current = null;
  }, []);

  const value = useMemo(() => ({ log, asking, ask, clear }), [log, asking, ask, clear]);
  return <TesterContext value={value}>{children}</TesterContext>;
}

/** Explica por qué contestó eso y deja corregirlo ahí mismo. */
function WhyThisReply({ reply, question }: { reply: BotReply; question: string }) {
  const { openFaq, editFaq, editPrice } = useEditors();
  const { ask } = useTester();
  const askAgain = () => void ask(question);
  const action = "font-semibold text-leaf-dark underline decoration-leaf/40 underline-offset-2 hover:decoration-leaf";

  switch (reply.source) {
    case "faq":
      return (
        <>
          Usó “{reply.matchTitle}”.{" "}
          <button type="button" className={action} onClick={() => editFaq(reply.matchId!, askAgain)}>
            Cambiar
          </button>
        </>
      );
    case "price":
      return (
        <>
          Usó el precio de “{reply.matchTitle}”.{" "}
          <button type="button" className={action} onClick={() => editPrice(reply.matchId!, askAgain)}>
            Cambiar
          </button>
        </>
      );
    case "price_list":
      return <>Mandó tus precios. Prueba a contestar con un número.</>;
    case "greeting":
      return (
        <>
          Mandó tu mensaje de bienvenida.{" "}
          <Link href="/ajustes" className={action}>
            Cambiar
          </Link>
        </>
      );
    case "human":
      return <>Te avisará en Inicio y pausará el bot solo en ese chat hasta que lo reactives.</>;
    case "silent":
      return <>El bot no contesta: aquí no hay nada que responder.</>;
    default:
      return (
        <>
          No supo contestar.{" "}
          <button type="button" className={action} onClick={() => openFaq({ question }, askAgain)}>
            Enseñarle
          </button>
        </>
      );
  }
}

export function Tester({ prompts, heading: Heading = "h2" }: { prompts: string[]; heading?: "h1" | "h2" }) {
  const { log, asking, ask, clear } = useTester();
  const [text, setText] = useState("");

  return (
    <section aria-label="Probar el bot" className="flex h-full min-h-0 flex-col bg-wall">
      <header className="flex items-center gap-3 border-b border-line bg-paper px-4 py-3">
        <BotFace mood={asking ? "busy" : "awake"} className="hidden size-9 text-pine [--eyes:var(--color-live)] lg:block" />
        <div className="min-w-0 flex-1">
          <Heading className="leading-tight font-semibold">Prueba el bot</Heading>
          <p className="text-[0.9375rem] text-soft">Escribe como tu cliente</p>
        </div>
        {log.length > 0 && (
          <Button variant="quiet" size="sm" onClick={clear}>
            Limpiar
          </Button>
        )}
      </header>

      {/* al revés para que el scroll se quede siempre en el último mensaje */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-5 py-5">
        {log.length === 0 ? (
          <p className="m-auto max-w-60 text-center text-soft">
            Lo que escribas aquí no se manda por WhatsApp.
          </p>
        ) : (
          <ol aria-live="polite" className="space-y-3">
            {log.map((entry) =>
              entry.from === "you" ? (
                <li key={entry.id}>
                  <Bubble side="right">{entry.text}</Bubble>
                </li>
              ) : (
                <li key={entry.id}>
                  {entry.reply.text && (
                    <Bubble side="left">
                      <WaText text={entry.reply.text} />
                    </Bubble>
                  )}
                  <p className="mt-1.5 text-[0.9375rem] text-soft">
                    <WhyThisReply reply={entry.reply} question={entry.question} />
                  </p>
                </li>
              )
            )}
          </ol>
        )}
      </div>

      <div className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none]">
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={asking}
            onClick={() => void ask(prompt)}
            className="h-10 shrink-0 rounded-full border border-line bg-paper px-3.5 text-[0.9375rem] font-medium hover:border-edge disabled:opacity-60 lg:h-9"
          >
            {prompt}
          </button>
        ))}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (asking || !text.trim()) return;
          void ask(text);
          setText("");
        }}
        className="flex items-center gap-2 border-t border-line bg-paper p-3"
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Mensaje de prueba"
          placeholder="Escribe un mensaje"
          autoComplete="off"
          enterKeyHint="send"
          className="h-11 min-w-0 flex-1 rounded-full bg-canvas px-4 text-base placeholder:text-soft focus:outline-2 focus:-outline-offset-1 focus:outline-leaf"
        />
        <button
          type="submit"
          aria-label="Enviar mensaje de prueba"
          disabled={asking || !text.trim()}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-leaf text-white transition-colors hover:bg-leaf-dark disabled:bg-edge"
        >
          <SendHorizontal className="size-5" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}

/** Página con el probador al lado: cambias algo a la izquierda y lo pruebas a la derecha. */
export function WithTester({ prompts, children }: { prompts: string[]; children: ReactNode }) {
  return (
    <div className="xl:flex xl:h-full">
      <div className="min-w-0 flex-1 xl:overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-8 sm:py-9">{children}</div>
      </div>
      <aside className="hidden w-[23.5rem] shrink-0 border-l border-line xl:block">
        <Tester prompts={prompts} />
      </aside>
    </div>
  );
}
