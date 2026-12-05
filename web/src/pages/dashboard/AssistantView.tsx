import { RotateCcw } from "lucide-react";
import { useEffect, useRef } from "react";

import { Bubble, Composer, FollowUps, Suggestions, Thinking } from "@/assistant/ChatParts";
import { STARTERS, useChat } from "@/assistant/chatStore";

/** Assistant en pleine page (Tableau de bord, vue Assistant). Même conversation que la fenêtre flottante. */
export function AssistantView() {
  const { messages, pending, followUps, send, reset } = useChat();
  const listRef = useRef<HTMLDivElement>(null);

  // Défilement automatique vers le dernier message
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, pending]);

  const bg = "rounded-[28px] bg-[radial-gradient(120%_80%_at_50%_0%,#FFFFFF_40%,#EEF1F5_100%)]";

  /* Écran d'accueil : titre, grande zone de saisie, suggestions */
  if (messages.length === 0) {
    return (
      <div className={`flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-10 ${bg}`}>
        <div className="flex w-full max-w-[620px] flex-col items-center">
          <h2 className="text-center font-display text-[clamp(34px,4vw,52px)] font-bold tracking-[-0.02em] text-ink">
            Que voulez-vous savoir ?
          </h2>
          <p className="mt-2 text-center text-[17px] text-ink-2">Posez une question précise sur le parc de Toamasina</p>
          <div className="mt-10 w-full">
            <Composer onSend={send} disabled={pending} autoFocus />
          </div>
          <div className="mt-9 w-full px-4">
            <Suggestions items={STARTERS} onPick={send} />
          </div>
        </div>
      </div>
    );
  }

  /* Conversation en cours */
  return (
    <div className={`flex min-h-0 flex-1 flex-col ${bg}`}>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-6 pt-6 pb-4">
          <div className="flex justify-end">
            <button type="button" onClick={reset} className="flex items-center gap-1.5 text-xs font-semibold text-sky-dark hover:text-navy">
              <RotateCcw size={13} aria-hidden="true" />
              Nouvelle conversation
            </button>
          </div>
          {messages.map((m) => (
            <Bubble key={m.id} m={m} />
          ))}
          {pending && <Thinking />}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3 px-6 pt-2 pb-6">
        {!pending && <FollowUps items={followUps} onPick={send} />}
        <Composer onSend={send} disabled={pending} autoFocus />
      </div>
    </div>
  );
}