import { useEffect } from "react";
import { X } from "lucide-react";

// The Memory tab's one side bar: a third column from 1400 px (docked), sliding over the page below that. No scrim or
// focus trap, so the composer stays usable while lines are inserted. Escape closes it unless a dialog or menu took it.
export function SidePanel({ title, docked, onClose, children }: { title: string; docked: boolean; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const place = docked ? "min-[1400px]:static min-[1400px]:z-auto min-[1400px]:w-auto min-[1400px]:rounded-[24px] min-[1400px]:shadow-[var(--shadow-soft)]" : "";
  return (
    <aside
      aria-label={title}
      className={`fixed inset-y-0 right-0 z-40 flex w-[min(30rem,92vw)] min-h-0 flex-col overflow-hidden bg-surface shadow-[var(--shadow-lift)] ${place}`}
    >
      <header className="flex items-center justify-between px-5 pb-3 pt-5">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <button onClick={onClose} aria-label={`Close ${title}`} className="grid size-8 place-items-center rounded-full text-ink-2 hover:bg-tint hover:text-ink">
          <X size={18} aria-hidden />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}
