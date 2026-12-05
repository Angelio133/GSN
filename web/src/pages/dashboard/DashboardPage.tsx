import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { RefreshCw } from "lucide-react";
import { Navigate, useNavigate, useSearchParams } from "react-router";

import { dashboard } from "@/api/dashboard";
import { sendChat } from "@/assistant/chatStore";
import { ErrorNote } from "@/components/ui/Table";
import { StatsView } from "@/pages/dashboard/StatsView";

/** Tableau de bord : statistiques du parc. L'assistant a sa propre page (/assistant). */
export function DashboardPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const stats = useQuery({ queryKey: ["dashboard"], queryFn: dashboard.get, refetchInterval: 30_000 });

  // Ancienne adresse de l'assistant
  if (params.get("vue") === "assistant") return <Navigate to="/assistant" replace />;

  function askFromStats(question?: string) {
    if (question) void sendChat(question);
    navigate("/assistant");
  }

  const updated = stats.dataUpdatedAt
    ? new Date(stats.dataUpdatedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-8 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div>
          <p className="text-xs font-bold tracking-[0.12em] text-teal-dark uppercase">Pilotage</p>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Tableau de bord</h1>
        </div>
        {updated && (
          <button
            type="button"
            onClick={() => void stats.refetch()}
            className="flex items-center gap-1.5 text-xs text-muted hover:text-navy"
            title="Actualiser maintenant"
          >
            <RefreshCw size={13} className={clsx(stats.isFetching && "animate-spin")} aria-hidden="true" />
            Mis à jour à {updated}
          </button>
        )}
      </header>

      <ErrorNote error={stats.error} />
      {stats.data ? (
        <StatsView data={stats.data} onAsk={askFromStats} />
      ) : (
        !stats.error && (
          <div className="grid grid-cols-4 gap-4" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 animate-pulse rounded-[20px] bg-canvas" />
            ))}
            <div className="col-span-2 h-72 animate-pulse rounded-[20px] bg-canvas" />
            <div className="col-span-2 h-72 animate-pulse rounded-[20px] bg-canvas" />
          </div>
        )
      )}
    </div>
  );
}
