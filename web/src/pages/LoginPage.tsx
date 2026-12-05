import { ArrowRight } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";

import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthContext";
import { Logo } from "@/components/Logo";
import { Field } from "@/components/ui/Field";

export function LoginPage() {
  const { state, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === "authenticated") return <Navigate to={from} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Connexion impossible pour le moment.");
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-wrap bg-white">
      <section className="flex min-w-0 flex-[1_1_480px] flex-col px-8 py-9 sm:px-14">
        <Logo />

        <form onSubmit={onSubmit} className="my-auto flex w-full max-w-[400px] flex-col gap-5 py-12" noValidate>
          <p className="text-xs font-bold tracking-[0.12em] text-teal-dark uppercase">Espace administration</p>
          <h1 className="font-display text-[38px] leading-[1.1] font-extrabold tracking-tight">
            Connexion à la plateforme de la Commune
          </h1>
          <p className="mb-1 text-[15px] leading-relaxed text-ink-2">
            Accès réservé aux agents habilités de la Commune urbaine de Toamasina.
          </p>

          <Field
            label="Adresse e-mail professionnelle"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="prenom.nom@toamasina.mg"
          />
          <Field
            label="Mot de passe"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          {error && (
            <p role="alert" className="rounded-xl bg-bad-bg px-4 py-3 text-sm font-medium text-bad-text">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !email || !password}
            className="mt-1 flex min-h-[52px] items-center justify-between rounded-full bg-navy py-1.5 pr-1.5 pl-6 text-sm font-semibold text-white transition-colors hover:bg-navy-soft disabled:cursor-not-allowed disabled:bg-navy/60"
          >
            {busy ? "Connexion…" : "Se connecter"}
            <span className="flex size-10 items-center justify-center rounded-full bg-white">
              <ArrowRight size={16} strokeWidth={2.4} className="text-navy" aria-hidden="true" />
            </span>
          </button>

          <p className="text-[13px] leading-relaxed text-muted">
            Nouveau compte ?{" "}
            <Link to="/demande-acces" className="font-semibold text-sky-dark hover:text-navy">
              Faire une demande d'accès
            </Link>
            . Elle sera validée par la Commune avant activation.
          </p>
        </form>

        <p className="text-xs text-muted">Connexion chiffrée · tentatives limitées · toute action est journalisée</p>
      </section>

      <aside className="flex min-w-0 flex-[1_1_560px] flex-col items-center justify-center gap-5 bg-beige p-10">
        <img
          src="/illustrations/toamasina-maquette.svg"
          alt="Maquette 3D d'une rue de Toamasina avec bajaja et cyclo-pousse"
          className="w-full max-w-[680px]"
        />
        <p className="max-w-[440px] text-center font-display text-xl leading-snug font-bold">
          Bajaja et cyclo-pousse de Toamasina, recensés et contrôlés au même endroit.
        </p>
      </aside>
    </div>
  );
}
