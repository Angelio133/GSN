import { AssistantView } from "@/pages/dashboard/AssistantView";

/** Assistant : questions en français ou en malagasy sur toute la plateforme, réponse lue en malagasy. */
export function AssistantPage() {
  return (
    <div className="mx-auto flex h-[calc(100dvh-80px)] min-h-[560px] w-full max-w-7xl flex-col gap-5 px-8 pb-8">
      <header className="pt-2">
        <p className="text-xs font-bold tracking-[0.12em] text-teal-dark uppercase">Aide à la décision</p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight">Assistant</h1>
      </header>
      <AssistantView />
    </div>
  );
}
