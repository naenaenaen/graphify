import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";

type SharedAttrs = Omit<InputHTMLAttributes<HTMLInputElement>, "prefix" | "size"> &
  Pick<TextareaHTMLAttributes<HTMLTextAreaElement>, "rows">;

export interface TextFieldProps extends SharedAttrs {
  label: ReactNode;
  name: string;
  hint?: ReactNode;
  error?: ReactNode;
  prefix?: ReactNode;
  suffix?: ReactNode;
  multiline?: boolean;
  /** Visually hide the label (still read by screen readers). */
  labelHidden?: boolean;
  className?: string;
}

export function TextField({
  label,
  name,
  hint,
  error,
  prefix,
  suffix,
  multiline = false,
  labelHidden = false,
  className,
  id,
  rows,
  disabled,
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? `df-${name}-${autoId}`;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  const common = {
    id: inputId,
    name,
    disabled,
    className: "df-field__input",
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
  };

  return (
    <div className={cx("df-field", error && "df-field--error", disabled && "df-field--disabled", className)}>
      <label htmlFor={inputId} className={cx("df-field__label", labelHidden && "df-visually-hidden")}>
        {label}
      </label>
      <div className="df-field__control">
        {prefix ? <span className="df-field__affix df-field__affix--prefix">{prefix}</span> : null}
        {multiline ? (
          <textarea
            {...common}
            rows={rows ?? 4}
            {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)}
          />
        ) : (
          <input type="text" {...common} {...rest} />
        )}
        {suffix ? <span className="df-field__affix df-field__affix--suffix">{suffix}</span> : null}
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
