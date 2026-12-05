import clsx from "clsx";
import { ArrowRight, ArrowUp, Loader2, Mic, Search, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router";

import { dashboard, type ChatFact } from "@/api/dashboard";
import type { ChatMessage } from "@/assistant/chatStore";

const TONE: Record<string, string> = {
  ok: "text-ok-text",
  warn: "text-warn-text",
  bad: "text-bad-text",
};

/* Dictée vocale du navigateur (Chrome, Edge) : le bouton micro n'apparaît que si elle existe */
interface Recognition {
  lang: string;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;
const w = (typeof window !== "undefined" ? window : {}) as unknown as Record<string, RecognitionCtor | undefined>;
const SpeechRecognitionCtor = w.SpeechRecognition ?? w.webkitSpeechRecognition;

/** Zone de saisie : contour aux tons de la marine du bouton d'envoi, micro, envoi. */
export function Composer({
  onSend,
  disabled,
  compact = false,
  autoFocus = false,
}: {
  onSend: (text: string) => void;
  disabled: boolean;
  compact?: boolean;
  autoFocus?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [listening, setListening] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recRef = useRef<Recognition | null>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  // La zone s'agrandit avec le texte
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, compact ? 110 : 160)}px`;
  }, [draft, compact]);

  useEffect(() => () => recRef.current?.stop(), []);

  function submit() {
    if (!draft.trim() || disabled) return;
    onSend(draft);
    setDraft("");
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  function toggleMic() {
    if (!SpeechRecognitionCtor) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new SpeechRecognitionCtor();
    rec.lang = "fr-FR";
    rec.interimResults = true;
    rec.onresult = (e) => setDraft(Array.from(e.results).map((r) => r[0].transcript).join(""));
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  const btn = compact ? "size-9" : "size-10";

  return (
    <form onSubmit={onSubmit} className="w-full">
      <div
        className={clsx(
          "rounded-[28px] border-[1.5px] border-navy/30 bg-[linear-gradient(180deg,#F6F7FA,#EEF1F5)] shadow-[0_0_0_4px_rgba(15,31,61,0.04),0_14px_34px_rgba(15,31,61,0.08)] transition-[border-color,box-shadow] focus-within:border-navy/70 focus-within:shadow-[0_0_0_4px_rgba(15,31,61,0.08),0_14px_34px_rgba(15,31,61,0.10)]",
          compact ? "rounded-[22px] px-4 pt-3 pb-2" : "px-5 pt-4 pb-3",
        )}
      >
        <label htmlFor={compact ? "chat-input-pop" : "chat-input"} className="sr-only">Votre question</label>
        <textarea
          id={compact ? "chat-input-pop" : "chat-input"}
          ref={inputRef}
          rows={1}
          maxLength={500}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={listening ? "Je vous écoute…" : "Posez votre question"}
          className={clsx(
            "block w-full resize-none bg-transparent leading-relaxed text-ink outline-none placeholder:text-ink-2",
            compact ? "min-h-6 text-sm" : "min-h-7 text-[15px]",
          )}
        />
        <div className={clsx("flex items-center justify-between", compact ? "mt-1.5" : "mt-3")}>
          <span className="truncate text-[11px] text-muted">{compact ? "Données du registre" : "Réponses calculées sur le registre de la Commune"}</span>
          <div className="flex items-center gap-1.5">
            {SpeechRecognitionCtor && (
              <button
                type="button"
                onClick={toggleMic}
                aria-label={listening ? "Arrêter la dictée" : "Dicter la question"}
                aria-pressed={listening}
                className={clsx(
                  "flex items-center justify-center rounded-full transition-colors",
                  btn,
                  listening ? "animate-pulse bg-bad-bg text-bad" : "text-ink hover:bg-white",
                )}
              >
                <Mic size={compact ? 16 : 18} aria-hidden="true" />
              </button>
            )}
            <button
              type="submit"
              disabled={!draft.trim() || disabled}
              aria-label="Envoyer"
              className={clsx(
                "flex items-center justify-center rounded-full bg-navy text-white transition-colors hover:bg-navy-soft disabled:bg-navy/30",
                btn,
              )}
            >
              <ArrowUp size={compact ? 16 : 18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

/** Liste de suggestions avec loupe, de plus en plus pâles. */
export function Suggestions({ items, onPick, small = false }: { items: string[]; onPick: (s: string) => void; small?: boolean }) {
  return (
    <ul className="flex w-full flex-col gap-0.5">
      {items.map((s, i) => (
        <li key={s}>
          <button
            type="button"
            onClick={() => onPick(s)}
            className={clsx(
              "group flex w-full items-center gap-3 rounded-xl px-2 text-left text-ink-2 transition-all hover:bg-white hover:opacity-100!",
              small ? "py-1.5 text-[13px]" : "py-2 text-sm",
            )}
            style={{ opacity: 1 - i * 0.28 }}
          >
            <Search size={small ? 14 : 16} className="shrink-0 text-muted group-hover:text-navy" aria-hidden="true" />
            <span className="group-hover:text-navy">{s}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Relances proposées après une réponse. */
export function FollowUps({ items, onPick }: { items: string[]; onPick: (s: string) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onPick(s)}
          className="flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-left text-xs text-ink-2 shadow-[0_2px_8px_rgba(15,31,61,0.06)] hover:text-navy"
        >
          <Search size={13} className="shrink-0 text-muted" aria-hidden="true" />
          {s}
        </button>
      ))}
    </div>
  );
}

export function Thinking() {
  return (
    <div className="flex items-center gap-2.5 text-[13px] text-muted" role="status">
      <span className="flex items-center gap-1" aria-hidden="true">
        <span className="dot-1 size-1.5 rounded-full bg-teal" />
        <span className="dot-2 size-1.5 rounded-full bg-teal" />
        <span className="dot-3 size-1.5 rounded-full bg-teal" />
      </span>
      L'assistant consulte la plateforme…
    </div>
  );
}

export function Bubble({ m, compact = false, onNavigate }: { m: ChatMessage; compact?: boolean; onNavigate?: () => void }) {
  if (m.role === "user") {
    return (
      <div className="page-in flex justify-end">
        <p className="max-w-[80%] rounded-[20px] rounded-br-md bg-navy px-4 py-2.5 text-sm whitespace-pre-wrap text-white">{m.text}</p>
      </div>
    );
  }
  return (
    <div className="page-in flex flex-col gap-2.5">
      <p
        className={clsx(
          "leading-relaxed",
          compact ? "text-sm" : "text-[15px]",
          m.error ? "rounded-2xl bg-bad-bg px-4 py-3 text-bad-text" : "text-ink",
        )}
      >
        {m.text}
      </p>
      {m.reply?.voice_mg && <VoiceButton id={m.id} text={m.reply.voice_mg} />}
      {m.reply && m.reply.facts.length > 0 && <Facts facts={m.reply.facts} compact={compact} />}
      {m.reply && m.reply.links.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {m.reply.links.map((l) => (
            <Link
              key={l.to + l.label}
              to={l.to}
              onClick={onNavigate}
              className="inline-flex items-center gap-1.5 rounded-full border border-navy bg-white px-3.5 py-1.5 text-xs font-semibold text-navy hover:bg-canvas"
            >
              {l.label}
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/* Voix malagasy : un seul lecteur pour toute l'application, audio gardé en mémoire par message */
const audioCache = new Map<string, string>();
let current: { audio: HTMLAudioElement; stop: () => void } | null = null;

function VoiceButton({ id, text }: { id: string; text: string }) {
  const [state, setState] = useState<"idle" | "loading" | "playing" | "error">("idle");

  async function toggle() {
    if (state === "playing") {
      current?.stop();
      return;
    }
    current?.stop();
    setState("loading");
    try {
      let url = audioCache.get(id);
      if (!url) {
        url = URL.createObjectURL(await dashboard.voice(text));
        audioCache.set(id, url);
      }
      const audio = new Audio(url);
      const stop = () => {
        audio.pause();
        setState("idle");
        if (current?.audio === audio) current = null;
      };
      audio.onended = stop;
      current = { audio, stop };
      await audio.play();
      setState("playing");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={toggle}
        disabled={state === "loading"}
        className="inline-flex items-center gap-1.5 rounded-full bg-teal/10 px-3 py-1.5 text-xs font-semibold text-navy hover:bg-teal/20 disabled:opacity-60"
        aria-label={state === "playing" ? "Arrêter la lecture" : "Écouter la réponse en malagasy"}
      >
        {state === "loading" ? (
          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
        ) : state === "playing" ? (
          <Square size={12} aria-hidden="true" />
        ) : (
          <Volume2 size={14} aria-hidden="true" />
        )}
        {state === "loading" ? "Préparation de la voix…" : state === "playing" ? "Arrêter" : "Écouter en malagasy"}
      </button>
      {state === "error" && <span className="text-xs text-muted">Voix indisponible, la réponse reste affichée.</span>}
    </div>
  );
}

function Facts({ facts, compact }: { facts: ChatFact[]; compact: boolean }) {
  return (
    <dl className={clsx("grid gap-2", compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4")}>
      {facts.map((f) => (
        <div key={f.label} className="rounded-2xl bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,31,61,0.05)]">
          <dt className="truncate text-[11px] text-muted">{f.label}</dt>
          <dd className={clsx("truncate font-display text-base font-bold", f.tone ? TONE[f.tone] : "text-navy")}>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
