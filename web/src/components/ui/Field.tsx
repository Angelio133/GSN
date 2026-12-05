import clsx from "clsx";
import { useId, type InputHTMLAttributes, type ReactNode } from "react";

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
  aside?: ReactNode; // ex. lien « Mot de passe oublié » à droite du libellé
}

export function Field({ label, hint, aside, className, id, ...props }: FieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={inputId} className="text-sm font-semibold text-ink">
          {label}
        </label>
        {aside}
      </div>
      <input
        id={inputId}
        aria-describedby={hintId}
        className={clsx(
          "min-h-12 rounded-xl border border-[#D5DAE1] bg-white px-4 text-base text-ink placeholder:text-muted/70",
          "outline-none transition-shadow focus:border-sky focus:ring-3 focus:ring-sky/20",
          className,
        )}
        {...props}
      />
      {hint && (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
