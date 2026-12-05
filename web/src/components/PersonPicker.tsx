import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Search } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { registry, type Driver, type Owner, type Page, type PersonRef } from "@/api/registry";

/** Recherche d'un propriétaire ou d'un conducteur existant, par nom, CIN ou téléphone. */
export function PersonPicker({
  kind,
  label,
  value,
  onChange,
}: {
  kind: "owner" | "driver";
  label: string;
  value: PersonRef | null;
  onChange: (p: PersonRef | null) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const { data, isFetching } = useQuery({
    queryKey: [kind, "pick", q],
    // Type explicite : propriétaires et conducteurs n'ont pas exactement les mêmes champs
    queryFn: (): Promise<Page<Owner | Driver>> => (kind === "owner" ? registry.owners({ q, page_size: 6 }) : registry.drivers({ q, page_size: 6 })),
    enabled: !value && q.length >= 2,
  });

  if (value) {
    return (
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">{label}</span>
        <div className="flex min-h-11 items-center justify-between rounded-xl border border-navy bg-canvas px-4">
          <span className="font-semibold">{value.full_name}</span>
          <button type="button" onClick={() => onChange(null)} className="text-sm font-semibold text-sky-dark hover:text-navy">
            Changer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="flex min-h-11 items-center gap-2 rounded-xl border border-[#D5DAE1] px-3 focus-within:border-sky focus-within:ring-3 focus-within:ring-sky/20">
        <Search size={15} className="text-muted" aria-hidden="true" />
        <input
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Nom, CIN ou téléphone (2 caractères min.)"
          className="flex-1 bg-transparent text-sm outline-none"
          autoComplete="off"
        />
      </div>
      {q.length >= 2 && (
        <ul className="max-h-56 overflow-auto rounded-xl border border-line">
          {isFetching && <li className="px-4 py-3 text-sm text-muted">Recherche…</li>}
          {!isFetching && data?.items.length === 0 && <li className="px-4 py-3 text-sm text-muted">Aucun résultat</li>}
          {data?.items.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onChange({ id: p.id, full_name: p.full_name })}
                className={clsx("flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-canvas")}
              >
                <span className="font-semibold">{p.full_name}</span>
                <span className="text-xs text-muted">{p.cin ?? p.phone ?? ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}