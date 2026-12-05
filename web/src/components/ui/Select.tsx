import clsx from "clsx";
import { useId, type SelectHTMLAttributes } from "react";

export function Select({
  label,
  className,
  children,
  id,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  const auto = useId();
  const sid = id ?? auto;
  const el = (
    <select
      id={sid}
      className={clsx(
        "min-h-11 rounded-xl border border-[#D5DAE1] bg-white px-3 text-sm text-ink outline-none focus:border-sky focus:ring-3 focus:ring-sky/20",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
  if (!label) return el;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={sid} className="text-sm font-semibold">
        {label}
      </label>
      {el}
    </div>
  );
}
