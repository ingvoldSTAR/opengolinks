"use client";

import { useEffect, useRef, useState } from "react";

export type ImportTab = { id: string; label: string; content: React.ReactNode };

/**
 * One import source per tab. Every panel stays mounted and the inactive ones are only hidden, so a report, a chosen file or
 * typed text is still there after looking at another tab. The chosen tab is kept in the address (?tab=) so a reload or a shared
 * link opens the same one.
 */
export function ImportTabs({ tabs, initial }: { tabs: ImportTab[]; initial: string }) {
  const [active, setActive] = useState(tabs.some((t) => t.id === initial) ? initial : tabs[0].id);
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") === active) return;
    url.searchParams.set("tab", active);
    window.history.replaceState(null, "", url);
  }, [active]);

  function choose(id: string, focus = false) {
    setActive(id);
    if (focus) buttons.current[id]?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const to =
      e.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : e.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (to === null) return;
    e.preventDefault();
    choose(tabs[to].id, true);
  }

  return (
    <div>
      <div role="tablist" aria-label="Where the links come from" className="flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t, i) => {
          const on = t.id === active;
          return (
            <button
              key={t.id}
              ref={(el) => {
                buttons.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`import-tab-${t.id}`}
              aria-selected={on}
              aria-controls={`import-panel-${t.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(t.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition-colors focus-visible:outline-offset-[-3px]! ${
                on ? "border-ink font-bold text-ink" : "border-transparent font-semibold text-ink/60 hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <section
          key={t.id}
          role="tabpanel"
          id={`import-panel-${t.id}`}
          aria-labelledby={`import-tab-${t.id}`}
          hidden={t.id !== active}
          className="card mt-4 p-5"
        >
          {t.content}
        </section>
      ))}
    </div>
  );
}
