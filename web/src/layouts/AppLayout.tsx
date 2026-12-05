import clsx from "clsx";
import { LogOut } from "lucide-react";
import { NavLink, Outlet, useLocation } from "react-router";

import { useAuth } from "@/auth/AuthContext";
import { TopProgress } from "@/components/Loading";
import { Logo } from "@/components/Logo";

export const NAV: { to: string; label: string; end?: boolean }[] = [
  { to: "/carte", label: "Carte 3D" },
  { to: "/registre", label: "Registre" },
  { to: "/controles", label: "Contrôles" },
  { to: "/analyses", label: "Analyses" },
  { to: "/tableau-de-bord", label: "Tableau de bord" },
  { to: "/assistant", label: "Assistant" },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function AppLayout() {
  const { state, logout } = useAuth();
  const user = state.user;
  const location = useLocation();

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <TopProgress />
      <header className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-6 px-8 py-5">
        <NavLink to="/" aria-label="Accueil Smart Mobility 501">
          <Logo />
        </NavLink>

        <nav aria-label="Navigation principale" className="flex flex-1 flex-wrap justify-center gap-7">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                clsx(
                  "py-2 text-[13px] font-semibold tracking-wide transition-colors",
                  isActive ? "text-navy shadow-[inset_0_-2px_0_var(--color-teal-dark)]" : "text-ink-2 hover:text-navy",
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        {user && (
          <div className="flex items-center gap-3">
            <span className="hidden text-right leading-tight sm:block">
              <span className="block text-[13px] font-semibold">{user.full_name}</span>
              <span className="block text-xs text-muted">Administrateur</span>
            </span>
            <span
              className="flex size-10 items-center justify-center rounded-full bg-navy text-[13px] font-bold text-white"
              aria-hidden="true"
            >
              {initials(user.full_name)}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Se déconnecter"
              className="flex size-10 items-center justify-center rounded-full border border-line text-ink transition-colors hover:bg-canvas"
            >
              <LogOut size={17} aria-hidden="true" />
            </button>
          </div>
        )}
      </header>

      <main key={location.pathname} className="page-in flex flex-1 flex-col">
        <Outlet />
      </main>
    </div>
  );
}
