import type { ReactNode } from "react";

export function TableShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13px]">{children}</table>
      </div>
      {footer}
    </div>
  );
}

export function Th({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <th className={`bg-canvas px-4 py-3 text-[11px] font-bold tracking-[0.08em] whitespace-nowrap text-muted uppercase ${className}`}>
      {children}
    </th>
  );
}

export function Td({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <td className={`border-t border-[#F0F2F5] px-4 py-3 whitespace-nowrap ${className}`}>{children}</td>;
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
  note,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  note?: string;
}) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F0F2F5] px-4 py-3 text-[13px] text-ink-2">
      <span>
        {from} à {to} sur {total}
        {note ? ` · ${note}` : ""}
      </span>
      <span className="flex gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className="min-h-9 rounded-full border border-[#D5DAE1] px-4 font-semibold disabled:opacity-40"
        >
          Précédent
        </button>
        <button
          type="button"
          disabled={to >= total}
          onClick={() => onPage(page + 1)}
          className="min-h-9 rounded-full border border-[#D5DAE1] px-4 font-semibold disabled:opacity-40"
        >
          Suivant
        </button>
      </span>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex min-h-11 flex-[1_1_280px] items-center gap-2 rounded-full border border-[#D5DAE1] bg-white px-4 focus-within:border-sky">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5A6474" strokeWidth="2" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M21 21l-4.3-4.3" />
      </svg>
      <input
        aria-label="Rechercher"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="flex-1 bg-transparent text-sm outline-none"
      />
    </label>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-xl bg-bad-bg px-4 py-3 text-sm font-medium text-bad-text">
      {error instanceof Error ? error.message : "Une erreur est survenue"}
    </p>
  );
}
