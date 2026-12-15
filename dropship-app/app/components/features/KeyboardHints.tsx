// Small keyboard hint chips: <Kbd>, <KeyCombo>, <KeyboardHint>, <KeyboardHints>.
//
// Keys are written as portable tokens ("mod", "shift", "enter", "up", ...) and
// rendered per platform: "mod" is ⌘ on Apple devices and Ctrl elsewhere.
// The server render always uses the non-Apple spelling; the platform is
// resolved after mount, so hydration never mismatches.
//
// Add `...keyboardHintsLinks()` to the host route's `links` export (the
// command palette's `commandPaletteLinks()` already includes it).

import { useSyncExternalStore, type ReactNode } from "react";

import { cx } from "../ui/cx";
import keyboardHintsStyles from "../../styles/features/keyboard-hints.css?url";

export function keyboardHintsLinks() {
  return [{ rel: "stylesheet", href: keyboardHintsStyles }];
}

function detectApple(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

const noopSubscribe = () => () => {};

/** True when the user is on macOS / iOS / iPadOS. Always false on the server and while hydrating. */
export function useIsApplePlatform(): boolean {
  return useSyncExternalStore(noopSubscribe, detectApple, () => false);
}

type KeyGlyph = { label: string; name: string };

function glyphFor(token: string, apple: boolean): KeyGlyph {
  switch (token.toLowerCase()) {
    case "mod":
      return apple ? { label: "⌘", name: "Command" } : { label: "Ctrl", name: "Control" };
    case "cmd":
    case "meta":
      return { label: "⌘", name: "Command" };
    case "ctrl":
      return { label: "Ctrl", name: "Control" };
    case "alt":
    case "option":
      return apple ? { label: "⌥", name: "Option" } : { label: "Alt", name: "Alt" };
    case "shift":
      return { label: "⇧", name: "Shift" };
    case "enter":
    case "return":
      return { label: "↵", name: "Enter" };
    case "esc":
    case "escape":
      return { label: "esc", name: "Escape" };
    case "up":
      return { label: "↑", name: "Up arrow" };
    case "down":
      return { label: "↓", name: "Down arrow" };
    case "left":
      return { label: "←", name: "Left arrow" };
    case "right":
      return { label: "→", name: "Right arrow" };
    case "tab":
      return { label: "tab", name: "Tab" };
    case "backspace":
      return { label: "⌫", name: "Backspace" };
    case "space":
      return { label: "space", name: "Space" };
    default:
      return { label: token.length === 1 ? token.toUpperCase() : token, name: token.toUpperCase() };
  }
}

export interface KbdProps {
  children: ReactNode;
  /** Spoken name for screen readers when the glyph is a symbol (e.g. "Command"). */
  title?: string;
  size?: "sm" | "md";
  className?: string;
}

/** One key cap. */
export function Kbd({ children, title, size = "md", className }: KbdProps) {
  return (
    <kbd className={cx("df-kbd", size === "sm" && "df-kbd--sm", className)} title={title}>
      {children}
    </kbd>
  );
}

export interface KeyComboProps {
  /** Portable key tokens, e.g. ["mod", "k"] or ["up"]. */
  keys: string[];
  size?: "sm" | "md";
  className?: string;
}

/** A chord of key caps ("⌘ K"). */
export function KeyCombo({ keys, size = "md", className }: KeyComboProps) {
  const apple = useIsApplePlatform();
  const glyphs = keys.map((k) => glyphFor(k, apple));
  return (
    <span className={cx("df-kbd-combo", className)} aria-label={glyphs.map((g) => g.name).join(" plus ")} role="img">
      {glyphs.map((g, i) => (
        <kbd key={`${g.label}-${i}`} className={cx("df-kbd", size === "sm" && "df-kbd--sm")} aria-hidden="true">
          {g.label}
        </kbd>
      ))}
    </span>
  );
}

export interface KeyboardHintSpec {
  /** One chord, or several alternative chords (rendered "↑ ↓"). */
  keys: string[] | string[][];
  label: string;
}

export interface KeyboardHintProps extends KeyboardHintSpec {
  size?: "sm" | "md";
  className?: string;
}

/** Key caps followed by a short label: "↵ Open". */
export function KeyboardHint({ keys, label, size = "sm", className }: KeyboardHintProps) {
  const chords: string[][] = Array.isArray(keys[0]) ? (keys as string[][]) : [keys as string[]];
  return (
    <span className={cx("df-kbd-hint", className)}>
      <span className="df-kbd-hint__keys">
        {chords.map((chord, i) => (
          <KeyCombo key={i} keys={chord} size={size} />
        ))}
      </span>
      <span className="df-kbd-hint__label">{label}</span>
    </span>
  );
}

export interface KeyboardHintsProps {
  hints: KeyboardHintSpec[];
  size?: "sm" | "md";
  className?: string;
  /** Accessible name for the group. */
  label?: string;
}

/** A row of hints, e.g. for a palette or editor footer. */
export function KeyboardHints({ hints, size = "sm", className, label = "Keyboard shortcuts" }: KeyboardHintsProps) {
  return (
    <div className={cx("df-kbd-hints", className)} role="group" aria-label={label}>
      {hints.map((h) => (
        <KeyboardHint key={h.label} keys={h.keys} label={h.label} size={size} />
      ))}
    </div>
  );
}
