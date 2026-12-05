import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-6">
      <div className="text-center">
        <p className="font-display text-6xl font-extrabold text-navy">404</p>
        <p className="mt-3 text-ink-2">Cette page n'existe pas.</p>
        <Link to="/" className="mt-6 inline-block font-semibold text-sky-dark hover:text-navy">
          Retour à l'accueil
        </Link>
      </div>
    </div>
  );
}
