import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { cx } from "./cx";
import { snappySpring } from "./motion";

export interface TabItem {
  id: string;
  label: ReactNode;
  count?: number;
}

export interface TabsProps {
  tabs: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** Accessible name for the tab list. */
  label?: string;
  className?: string;
}

/** Segmented tabs with a spring pill that glides between tabs (shared layoutId). */
export function Tabs({ tabs, value, onChange, label = "Views", className }: TabsProps) {
  const groupId = useId();
  const reduced = useReducedMotion() ?? false;
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next >= 0) {
      e.preventDefault();
      refs.current[next]?.focus();
      onChange(tabs[next].id);
    }
  };

  return (
    <LayoutGroup id={groupId}>
      <div className={cx("df-tabs", className)} role="tablist" aria-label={label}>
        {tabs.map((tab, i) => {
          const selected = tab.id === value;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className="df-tabs__tab"
              onClick={() => onChange(tab.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              {selected ? (
                <motion.span
                  layoutId="df-tab-pill"
                  className="df-tabs__pill"
                  transition={reduced ? { duration: 0 } : snappySpring}
                />
              ) : null}
              <span className="df-tabs__label">{tab.label}</span>
              {typeof tab.count === "number" ? (
                <span className="df-tabs__count">{tab.count > 999 ? "999+" : tab.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
