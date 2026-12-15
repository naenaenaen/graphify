import type { SVGProps } from "react";
import { cx } from "./cx";

// Hand-drawn 20px-grid icon set. Strokes are 1.5px at any rendered size
// (non-scaling stroke), round caps and joins.

const PATHS = {
  import: (
    <>
      <path d="M10 3v9" />
      <path d="M6.5 8.5 10 12l3.5-3.5" />
      <path d="M3.5 12.5v1.75a2.25 2.25 0 0 0 2.25 2.25h8.5a2.25 2.25 0 0 0 2.25-2.25V12.5" />
    </>
  ),
  box: (
    <>
      <path d="M10 2.75 16.5 6v8L10 17.25 3.5 14V6L10 2.75Z" />
      <path d="M3.5 6 10 9.25 16.5 6" />
      <path d="M10 9.25v8" />
      <path d="m6.75 4.4 6.5 3.25" />
    </>
  ),
  cart: (
    <>
      <path d="M2.75 3.5h1.9c.36 0 .66.25.73.6l1.6 8.3c.07.35.38.6.73.6h7.13c.35 0 .65-.24.73-.58l1.2-5.17a.75.75 0 0 0-.73-.92H5.35" />
      <circle cx="8" cy="16.25" r="1" />
      <circle cx="14.25" cy="16.25" r="1" />
    </>
  ),
  settings: (
    <>
      <path d="M3.5 6.25h6" />
      <path d="M13.5 6.25h3" />
      <circle cx="11.5" cy="6.25" r="2" />
      <path d="M3.5 13.75h2" />
      <path d="M9.5 13.75h7" />
      <circle cx="7.5" cy="13.75" r="2" />
    </>
  ),
  sparkle: (
    <>
      <path d="M9 2.75c.45 3.3 1.95 4.8 5.25 5.25C10.95 8.45 9.45 9.95 9 13.25 8.55 9.95 7.05 8.45 3.75 8 7.05 7.55 8.55 6.05 9 2.75Z" />
      <path d="M15 12.5c.2 1.45.8 2.05 2.25 2.25-1.45.2-2.05.8-2.25 2.25-.2-1.45-.8-2.05-2.25-2.25 1.45-.2 2.05-.8 2.25-2.25Z" />
    </>
  ),
  link: (
    <>
      <path d="M8.6 11.4a3.1 3.1 0 0 0 4.4 0l2.5-2.5a3.1 3.1 0 0 0-4.4-4.4l-.85.85" />
      <path d="M11.4 8.6a3.1 3.1 0 0 0-4.4 0l-2.5 2.5a3.1 3.1 0 0 0 4.4 4.4l.85-.85" />
    </>
  ),
  "arrow-right": (
    <>
      <path d="M3.75 10h12.5" />
      <path d="m11.25 5 5 5-5 5" />
    </>
  ),
  check: <path d="m4.5 10.5 3.5 3.5 7.5-8" />,
  x: (
    <>
      <path d="m5.5 5.5 9 9" />
      <path d="m14.5 5.5-9 9" />
    </>
  ),
  refresh: (
    <>
      <path d="M16 10a6 6 0 0 1-10.6 3.85" />
      <path d="M4 10a6 6 0 0 1 10.6-3.85" />
      <path d="M14.75 3.25v3h-3" />
      <path d="M5.25 16.75v-3h3" />
    </>
  ),
  external: (
    <>
      <path d="M11.5 3.5h5v5" />
      <path d="m16.5 3.5-7 7" />
      <path d="M14.5 11.5v3a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
    </>
  ),
  truck: (
    <>
      <path d="M2.75 5.75c0-.55.45-1 1-1h6.5c.55 0 1 .45 1 1v7.5h-8.5v-7.5Z" />
      <path d="M11.25 8h3.05l2.45 2.75v2.5h-5.5" />
      <circle cx="6" cy="14.75" r="1.5" />
      <circle cx="14" cy="14.75" r="1.5" />
    </>
  ),
  trash: (
    <>
      <path d="M3.5 5.5h13" />
      <path d="M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5" />
      <path d="m5 5.5.8 10a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4l.8-10" />
      <path d="M8.5 9v4.5" />
      <path d="M11.5 9v4.5" />
    </>
  ),
  search: (
    <>
      <circle cx="9" cy="9" r="5.25" />
      <path d="m13 13 3.75 3.75" />
    </>
  ),
  plus: (
    <>
      <path d="M10 4v12" />
      <path d="M4 10h12" />
    </>
  ),
  "chevron-left": <path d="M12.5 4.5 7 10l5.5 5.5" />,
  "chevron-right": <path d="M7.5 4.5 13 10l-5.5 5.5" />,
  "chevron-down": <path d="M4.5 7.5 10 13l5.5-5.5" />,
  alert: (
    <>
      <path d="M8.7 3.6a1.5 1.5 0 0 1 2.6 0l5.95 10.4a1.5 1.5 0 0 1-1.3 2.25H4.05a1.5 1.5 0 0 1-1.3-2.25L8.7 3.6Z" />
      <path d="M10 8v3.25" />
      <path d="M10 13.75h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="10" cy="10" r="6.75" />
      <path d="M10 9.25v4" />
      <path d="M10 6.5h.01" />
    </>
  ),
  copy: (
    <>
      <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
      <path d="M13 7V5.5a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="3.5" width="14" height="13" rx="2.5" />
      <circle cx="7.5" cy="8" r="1.25" />
      <path d="m3.5 14 3.6-3.6a1 1 0 0 1 1.4 0L12 14m-1.5-1.5 1.6-1.6a1 1 0 0 1 1.4 0l3 3" />
    </>
  ),
  home: (
    <>
      <path d="M3.5 8.75 10 3.5l6.5 5.25v6.75a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V8.75Z" />
      <path d="M8 17v-4.25a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V17" />
    </>
  ),
  store: (
    <>
      <path d="M3.25 7.5 4.5 3.75h11l1.25 3.75" />
      <path d="M3.25 7.5a2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0" />
      <path d="M4.25 9.5v5.75a1 1 0 0 0 1 1h9.5a1 1 0 0 0 1-1V9.5" />
      <path d="M8.25 16.25V12.5h3.5v3.75" />
    </>
  ),
  tag: (
    <>
      <path d="M3.25 4.25v4.6c0 .4.16.78.44 1.06l6.6 6.6a1.5 1.5 0 0 0 2.12 0l4.06-4.06a1.5 1.5 0 0 0 0-2.12l-6.6-6.6a1.5 1.5 0 0 0-1.06-.44h-4.6a1 1 0 0 0-1 1Z" />
      <circle cx="6.75" cy="6.75" r="1" />
    </>
  ),
  clock: (
    <>
      <circle cx="10" cy="10" r="6.75" />
      <path d="M10 6.25V10l2.5 1.75" />
    </>
  ),
  globe: (
    <>
      <circle cx="10" cy="10" r="6.75" />
      <path d="M3.5 10h13" />
      <path d="M10 3.25c1.9 1.85 2.75 4.1 2.75 6.75S11.9 14.9 10 16.75C8.1 14.9 7.25 12.65 7.25 10S8.1 5.1 10 3.25Z" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="10" r=".9" />
      <circle cx="10" cy="10" r=".9" />
      <circle cx="15" cy="10" r=".9" />
    </>
  ),
  key: (
    <>
      <circle cx="7" cy="13" r="3.25" />
      <path d="m9.3 10.7 6.2-6.2" />
      <path d="m13.5 6.5 2 2" />
      <path d="m11.75 8.25 1.5 1.5" />
    </>
  ),
  eye: (
    <>
      <path d="M2.75 10S5.25 4.75 10 4.75 17.25 10 17.25 10 14.75 15.25 10 15.25 2.75 10 2.75 10Z" />
      <circle cx="10" cy="10" r="2.25" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
  /** Accessible label. Without it the icon is decorative (aria-hidden). */
  title?: string;
}

export function Icon({ name, size = 16, title, className, ...rest }: IconProps) {
  const body = PATHS[name] ?? PATHS.box;
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      className={cx("df-icon", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {body}
    </svg>
  );
}
