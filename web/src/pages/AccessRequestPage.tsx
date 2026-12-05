import { CheckCircle2 } from "lucide-react";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router";

import { ApiError, requestAccess } from "@/api/client";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";

export function AccessRequestPage() {
  const [form, setForm] = useState({ email: "", full_name: "", phone: "", password: "" });
  const [role, setRole] = useState<"agent" | "admin">("agent");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setDone(
        await requestAccess({
          email: form.email.trim(),
          full_name: form.full_name.trim(),
          phone: form.phone.trim() || undefined,
          password: form.password,
          requested_role: role,
        }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Envoi impossible pour le moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas px-6 py-9">
      <div className="mx-auto max-w-[460px]">
        <Link to="/connexion" aria-label="Retour à la connexion">
          <Logo />
        </Link>

        <div className="mt-10 rounded-3xl border border-line bg-white p-8">
          {done ? (
            <div className="flex flex-col items-start gap-4">
              <CheckCircle2 className="text-teal" size={32} aria-hidden="true" />
              <h1 className="font-display text-2xl font-extrabold">Demande envoyée</h1>
              <p className="text-ink-2">{done}</p>
              <Link to="/connexion" className="font-semibold text-sky-dark hover:text-navy">
                Retour à la connexion
              </Link>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="flex flex-col gap-5">
              <div>
                <h1 className="font-display text-2xl font-extrabold">Demande d'accès</h1>
                <p className="mt-2 text-sm text-ink-2">
                  Votre compte restera inactif jusqu'à sa validation par la Commune.
                </p>
              </div>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-semibold">Profil demandé</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(["agent", "admin"] as const).map((r) => (
                    <label
                      key={r}
                      className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold ${
                        role === r ? "border-navy bg-navy text-white" : "border-[#D5DAE1] bg-white text-ink"
                      }`}
                    >
                      <input
                        type="radio"
                        name="role"
                        value={r}
                        checked={role === r}
                        onChange={() => setRole(r)}
                        className="sr-only"
                      />
                      {r === "agent" ? "Agent municipal" : "Administrateur"}
                    </label>
                  ))}
                </div>
              </fieldset>

              <Field label="Nom complet" required value={form.full_name} onChange={set("full_name")} autoComplete="name" />
              <Field label="E-mail professionnel" type="email" required value={form.email} onChange={set("email")} autoComplete="email" />
              <Field label="Téléphone (facultatif)" type="tel" value={form.phone} onChange={set("phone")} autoComplete="tel" />
              <Field
                label="Mot de passe"
                type="password"
                required
                minLength={10}
                value={form.password}
                onChange={set("password")}
                autoComplete="new-password"
                hint="Au moins 10 caractères, avec des lettres et des chiffres."
              />

              {error && (
                <p role="alert" className="rounded-xl bg-bad-bg px-4 py-3 text-sm font-medium text-bad-text">
                  {error}
                </p>
              )}

              <Button type="submit" disabled={busy}>
                {busy ? "Envoi…" : "Envoyer la demande"}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
