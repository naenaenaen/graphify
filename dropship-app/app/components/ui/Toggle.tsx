import { useId, useState, type ChangeEvent, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cx } from "./cx";
import { snappySpring } from "./motion";

export interface ToggleProps {
  label: ReactNode;
  name: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean, event: ChangeEvent<HTMLInputElement>) => void;
  hint?: ReactNode;
  disabled?: boolean;
  value?: string;
  id?: string;
  className?: string;
}

/** Switch backed by a native checkbox, so it submits with forms. */
export function Toggle({
  label,
  name,
  checked,
  defaultChecked,
  onChange,
  hint,
  disabled,
  value,
  id,
  className,
}: ToggleProps) {
  const autoId = useId();
  const inputId = id ?? `df-${name}-${autoId}`;
  const controlled = checked !== undefined;
  const [internal, setInternal] = useState(defaultChecked ?? false);
  const on = controlled ? checked : internal;
  const reduced = useReducedMotion() ?? false;

  return (
    <label htmlFor={inputId} className={cx("df-toggle", className)}>
      <input
        id={inputId}
        type="checkbox"
        role="switch"
        name={name}
        value={value}
        className="df-toggle__input"
        checked={on}
        disabled={disabled}
        aria-checked={on}
        onChange={(e) => {
          if (!controlled) setInternal(e.target.checked);
          onChange?.(e.target.checked, e);
        }}
      />
      <span className="df-toggle__track" aria-hidden="true">
        <motion.span
          className="df-toggle__thumb"
          initial={false}
          animate={{ x: on ? 16 : 0 }}
          transition={reduced ? { duration: 0 } : snappySpring}
        />
      </span>
      <span className="df-toggle__text">
        <span>{label}</span>
        {hint ? <span className="df-toggle__hint">{hint}</span> : null}
      </span>
    </label>
  );
}
