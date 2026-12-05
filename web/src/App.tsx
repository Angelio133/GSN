import { createBrowserRouter, Navigate, RouterProvider } from "react-router";

import { RequireAdmin } from "@/auth/RequireAdmin";
import { AppLayout } from "@/layouts/AppLayout";
import { AccessRequestPage } from "@/pages/AccessRequestPage";
import { AnalysesPage } from "@/pages/analyses/AnalysesPage";
import { ControlsPage } from "@/pages/ControlsPage";
import { DashboardPage } from "@/pages/dashboard/DashboardPage";
import { AssistantPage } from "@/pages/assistant/AssistantPage";
import { HomePage } from "@/pages/HomePage";
import { LoginPage } from "@/pages/LoginPage";
import { MapPage } from "@/pages/MapPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { DriversPage, OwnersPage } from "@/pages/registry/PeoplePages";
import { RegistryLayout } from "@/pages/registry/RegistryLayout";
import { VehicleDetailPage } from "@/pages/registry/VehicleDetailPage";
import { VehiclesPage } from "@/pages/registry/VehiclesPage";

const router = createBrowserRouter([
  { path: "/connexion", element: <LoginPage /> },
  { path: "/demande-acces", element: <AccessRequestPage /> },
  {
    element: <RequireAdmin />,
    children: [
      // La carte occupe tout l'écran, avec son propre en-tête flottant (comme la maquette)
      { path: "carte", element: <MapPage /> },
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <HomePage /> },
          {
            path: "registre",
            element: <RegistryLayout />,
            children: [
              { index: true, element: <VehiclesPage /> },
              { path: "proprietaires", element: <OwnersPage /> },
              { path: "conducteurs", element: <DriversPage /> },
              { path: "vehicules/:id", element: <VehicleDetailPage /> },
            ],
          },
          { path: "controles", element: <ControlsPage /> },
          { path: "analyses", element: <AnalysesPage /> },
          { path: "tableau-de-bord", element: <DashboardPage /> },
          { path: "assistant", element: <AssistantPage /> },
          // Ancienne adresse : la simulation est remplacée par le tableau de bord
          { path: "simulation", element: <Navigate to="/tableau-de-bord" replace /> },
        ],
      },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
