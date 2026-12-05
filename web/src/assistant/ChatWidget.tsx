import clsx from "clsx";
import { Maximize2, MessageSquare, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { Bubble, Composer, FollowUps, Suggestions, Thinking } from "@/assistant/ChatParts";
import { STARTERS, useChat } from "@/assistant/chatStore";

/**
 * Fenêtre flottante de l'assistant, en bas à droite de toutes les pages de l'administration.
 * Partage la conversation avec la page Tableau de bord (vue Assistant).
 */
export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const { messages, pending, followUps, send, reset } = useChat();
  const listRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  // Inutile quand l'assistant est déjà affiché en pleine page
  const onFullPage = location.pathname === "/tableau-de-bord" && new URLSearchParams(location.search).get("vue") === "assistant";

  useEffect(() => {
    if (onFullPage) setOpen(false);
  }, [onFullPage]);

  useEffect(() => {
    if (open) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [open, messages.length, pending]);

  // Échap ferme la fenêtre
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (onFullPage) return null;

  const unread = !open && pending;

  return (
    <div className="fixed right-6 bottom-6 z-40 flex flex-col items-end gap-3">
      {open && (
        <section
          role="dialog"
          aria-label="Assistant"
          className="flex h-[min(600px,calc(100dvh-120px))] w-[min(400px,calc(100vw-32px))] flex-col overflow-hidden rounded-[26px] border border-navy/10 bg-[radial-gradient(130%_70%_at_50%_0%,#FFFFFF_45%,#EEF1F5_100%)] shadow-[0_24px_60px_rgba(15,31,61,0.22)]"
        >
          <header className="flex items-center gap-3 border-b border-navy/5 px-4 py-3">
            <span className="flex size-8 items-center justify-center rounded-full bg-navy text-white">
              <MessageSquare size={15} aria-hidden="true" />
            </span>
            <span className="flex-1 leading-tight">
              <span className="block font-display text-[15px] font-bold">Assistant</span>
              <span className="block text-[11px] text-muted">Registre de la Commune de Toamasina</span>
            </span>
            {messages.length > 0 && (
              <HeaderBtn label="Nouvelle conversation" onClick={reset}>
                <RotateCcw size={15} />
              </HeaderBtn>
            )}
            <Link
              to="/tableau-de-bord?vue=assistant"
              aria-label="Ouvrir en plein écran"
              title="Ouvrir en plein écran"
              className="flex size-8 items-center justify-center rounded-full text-ink-2 hover:bg-white hover:text-navy"
            >
              <Maximize2 size={15} aria-hidden="true" />
            </Link>
            <HeaderBtn label="Fermer" onClick={() => setOpen(false)}>
              <X size={16} />
            </HeaderBtn>
          </header>

          <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4" aria-live="polite">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-center gap-5 px-1">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight">Que voulez-vous savoir ?</h2>
                  <p className="mt-1 text-[13px] text-ink-2">Conformité, échéances, un véhicule, un quartier, les contrôles.</p>
                </div>
                <Suggestions items={STARTERS} onPick={send} small />
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {messages.map((m) => (
                  <Bubble key={m.id} m={m} compact onNavigate={() => setOpen(false)} />
                ))}
                {pending && <Thinking />}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2.5 px-3 pt-1 pb-3">
            {messages.length > 0 && !pending && <FollowUps items={followUps.slice(0, 2)} onPick={send} />}
            <Composer onSend={send} disabled={pending} compact autoFocus />
          </div>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Fermer l'assistant" : "Ouvrir l'assistant"}
        aria-expanded={open}
        className={clsx(
          "relative flex items-center gap-2.5 rounded-full bg-navy text-white shadow-[0_12px_30px_rgba(15,31,61,0.30)] transition-all hover:bg-navy-soft",
          open ? "size-14 justify-center" : "h-14 pr-5 pl-4",
        )}
      >
        {open ? <X size={20} aria-hidden="true" /> : <MessageSquare size={20} aria-hidden="true" />}
        {!open && <span className="text-[13px] font-semibold">Assistant</span>}
        {unread && <span className="absolute -top-0.5 -right-0.5 size-3 animate-pulse rounded-full border-2 border-white bg-teal" />}
      </button>
    </div>
  );
}

function HeaderBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-8 items-center justify-center rounded-full text-ink-2 hover:bg-white hover:text-navy"
    >
      {children}
    </button>
  );
}