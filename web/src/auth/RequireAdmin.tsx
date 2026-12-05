import { Navigate, Outlet, useLocation } from "react-router";

import { useAuth } from "@/auth/AuthContext";
import { BrandLoader } from "@/components/Loading";
import { Button } from "@/components/ui/Button";

/** Le web est réservé à la Commune. Les agents et propriétaires utilisent l'application mobile.
 *  (Le backend refuse de toute façon chaque route admin aux autres rôles.) */
export function RequireAdmin() {
  const { state, logout } = useAuth();
  const location = useLocation();

  if (state.status === "loading") {
    return (
      <div className="grid min-h-screen place-items-center bg-canvas" role="status" aria-live="polite">
        <BrandLoader label="Reprise de la session…" compact />
      </div>
    );
  }

  if (state.status === "anonymous") {
    return <Navigate to="/connexion" replace state={{ from: location.pathname }} />;
  }

  if (state.user.role_code !== "admin") {
    return (
      <div className="grid min-h-screen place-items-center bg-canvas px-6">
        <div className="max-w-md rounded-3xl border border-line bg-white p-8 text-center">
          <h1 className="font-display text-2xl font-extrabold">Espace réservé à la Commune</h1>
          <p className="mt-3 text-ink-2">
            Votre compte ({state.user.role_code === "agent" ? "agent" : "propriétaire"}) s'utilise depuis
            l'application mobile Smart Mobility 501.
          </p>
          <Button className="mt-6" variant="outline" onClick={() => void logout()}>
            Se déconnecter
          </Button>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
