import clsx from "clsx";
import { NavLink, Outlet } from "react-router";

const TABS = [
  { to: "/registre", label: "Véhicules", end: true },
  { to: "/registre/proprietaires", label: "Propriétaires" },
  { to: "/registre/conducteurs", label: "Conducteurs" },
];

export function RegistryLayout() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-8 pt-4 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-bold tracking-[0.12em] text-teal-dark uppercase">Registre</p>
          <h1 className="font-display text-[34px] font-extrabold tracking-tight">Connaître le parc</h1>
        </div>
        <nav aria-label="Sections du registre" className="flex gap-1 rounded-full border border-line bg-white p-1">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                clsx(
                  "flex min-h-10 items-center rounded-full px-4 text-[13px] font-semibold transition-colors",
                  isActive ? "bg-navy text-white" : "text-ink-2 hover:text-navy",
                )
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
      </div>
      <Outlet />
    </div>
  );
}
