import { useEffect, useState } from "react";
import { cx } from "./cx";

export interface ProductThumbProps {
  src?: string | null;
  alt: string;
  /** Square size in px. Default 56. */
  size?: number;
  radius?: number;
  className?: string;
}

function safeSrc(src: string | null | undefined): string | null {
  if (!src) return null;
  const s = src.trim();
  if (s.startsWith("//")) return `https:${s}`;
  if (/^https?:\/\//i.test(s) || s.startsWith("/") || s.startsWith("data:image/")) return s;
  return null;
}

/** Product image with fade-in and designed fallback art when missing or broken. */
export function ProductThumb({ src, alt, size = 56, radius, className }: ProductThumbProps) {
  const url = safeSrc(src);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(url ? "loading" : "error");

  useEffect(() => {
    setStatus(url ? "loading" : "error");
  }, [url]);

  return (
    <span
      className={cx("df-thumb", className)}
      style={{ width: size, height: size, borderRadius: radius ?? Math.max(8, Math.round(size * 0.2)) }}
    >
      {url && status !== "error" ? (
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={cx("df-thumb__img", status === "loading" && "df-thumb__img--loading")}
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("error")}
          ref={(el) => {
            // Images can finish (or fail) before hydration attaches onLoad/onError.
            if (el && el.complete && status === "loading") setStatus(el.naturalWidth > 0 ? "loaded" : "error");
          }}
        />
      ) : null}
      {status === "error" ? (
        <span className="df-thumb__fallback" role="img" aria-label={alt}>
          <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <path d="M20 7.5 32 13.5v13L20 32.5 8 26.5v-13L20 7.5Z" fill="currentColor" fillOpacity=".08" />
            <path
              d="M20 7.5 32 13.5v13L20 32.5 8 26.5v-13L20 7.5ZM8 13.5l12 6 12-6M20 19.5v13M14 10.5l12 6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </span>
      ) : null}
    </span>
  );
}
