/**
 * Conversation de l'assistant, partagée entre la page Tableau de bord et la fenêtre flottante.
 * Un seul état pour toute l'application : une question posée dans la fenêtre se retrouve sur la page, et inversement.
 * Gardée dans sessionStorage (effacée à la fermeture de l'onglet et à la déconnexion).
 */
import { useSyncExternalStore } from "react";

import { dashboard, type ChatReply } from "@/api/dashboard";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  reply?: ChatReply;
  error?: boolean;
}

interface ChatState {
  messages: ChatMessage[];
  pending: boolean;
}

const STORE_KEY = "sm501.chat";
let seq = 0;
const nextId = () => `m${Date.now()}-${++seq}`; // crypto.randomUUID n'existe pas hors HTTPS (ex. http://IP:8080)

function load(): ChatMessage[] {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    const parsed = raw ? (JSON.parse(raw) as ChatMessage[]) : [];
    return parsed.filter((m) => m.text); // ignore l'ancien message d'accueil vide
  } catch {
    return [];
  }
}

let state: ChatState = { messages: load(), pending: false };
let generation = 0; // change à chaque nouvelle conversation : une réponse en retard est ignorée
const listeners = new Set<() => void>();

function set(next: Partial<ChatState>) {
  state = { ...state, ...next };
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(state.messages.slice(-40)));
  } catch {
    /* stockage indisponible : la conversation reste en mémoire */
  }
  listeners.forEach((l) => l());
}

export async function sendChat(text: string): Promise<void> {
  const q = text.trim();
  if (!q || state.pending) return;
  const gen = generation;
  const history = state.messages
    .filter((m) => !m.error)
    .slice(-6)
    .map((m) => ({ role: m.role, text: m.text }));
  set({ messages: [...state.messages, { id: nextId(), role: "user", text: q }], pending: true });
  try {
    const reply = await dashboard.chat(q, history);
    if (gen !== generation) return;
    set({ messages: [...state.messages, { id: nextId(), role: "assistant", text: reply.reply, reply }], pending: false });
  } catch {
    if (gen !== generation) return;
    set({
      messages: [
        ...state.messages,
        { id: nextId(), role: "assistant", text: "Le service ne répond pas pour le moment. Réessayez dans un instant.", error: true },
      ],
      pending: false,
    });
  }
}

export function resetChat(): void {
  generation++;
  set({ messages: [], pending: false });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useChat() {
  const s = useSyncExternalStore(subscribe, () => state);
  const last = [...s.messages].reverse().find((m) => m.role === "assistant" && m.reply);
  return {
    messages: s.messages,
    pending: s.pending,
    followUps: last?.reply?.suggestions.slice(0, 3) ?? [],
    send: sendChat,
    reset: resetChat,
  };
}

export const STARTERS = [
  "Combien de véhicules sont non conformes ?",
  "Quels documents expirent ce mois-ci ?",
  "Quel quartier a le plus de véhicules ?",
];
