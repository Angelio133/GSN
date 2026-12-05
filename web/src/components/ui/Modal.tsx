import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/** Boîte de dialogue native (<dialog>) : focus piégé et touche Échap gérés par le navigateur. */
export function Modal({
  open,
  title,
  onClose,
  children,
  width = 520,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      style={{ maxWidth: width }}
      className="m-auto w-[calc(100%-32px)] rounded-3xl border border-line bg-white p-0 text-ink shadow-2xl backdrop:bg-navy/40"
    >
      <div className="flex items-center justify-between border-b border-line px-6 py-4">
        <h2 className="font-display text-lg font-bold">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="flex size-9 items-center justify-center rounded-full hover:bg-canvas"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="px-6 py-5">{open && children}</div>
    </dialog>
  );
}
