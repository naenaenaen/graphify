import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";

export interface SelectOption {
  label: string;
  value: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> {
  label: ReactNode;
  name: string;
  options: SelectOption[];
  hint?: ReactNode;
  error?: ReactNode;
  placeholder?: string;
  labelHidden?: boolean;
}

export function Select({
  label,
  name,
  options,
  hint,
  error,
  placeholder,
  labelHidden,
  className,
  id,
  disabled,
  ...rest
}: SelectProps) {
  const autoId = useId();
  const selectId = id ?? `df-${name}-${autoId}`;
  const hintId = hint ? `${selectId}-hint` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  return (
    <div className={cx("df-field", error && "df-field--error", disabled && "df-field--disabled", className)}>
      <label htmlFor={selectId} className={cx("df-field__label", labelHidden && "df-visually-hidden")}>
        {label}
      </label>
      <div className="df-field__control">
        <select
          id={selectId}
          name={name}
          disabled={disabled}
          className="df-field__input df-select"
          aria-invalid={error ? true : undefined}
          aria-describedby={[errorId, hintId].filter(Boolean).join(" ") || undefined}
          {...rest}
        >
          {placeholder ? (
            <option value="" disabled>
              {placeholder}
            </option>
          ) : null}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <span className="df-field__chevron">
          <Icon name="chevron-down" size={14} />
        </span>
      </div>
      {error ? (
        <span id={errorId} className="df-field__error" role="alert">
          <Icon name="alert" size={13} />
          {error}
        </span>
      ) : null}
      {hint ? (
        <span id={hintId} className="df-field__hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
