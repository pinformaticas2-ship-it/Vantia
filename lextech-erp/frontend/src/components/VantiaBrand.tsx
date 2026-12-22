import { useId } from "react";

type VantiaBrandProps = {
  size?: number;
  showWordmark?: boolean;
  theme?: "light" | "dark";
  subtitle?: string;
  className?: string;
};

// Logo de Dominica (22/12/2026): la D se apoya en una columna clásica.
// El mismo dibujo está en public/dominica-mark.svg (y sus PNG para el icono de la app).
export function BrandMark({ size = 44, className = "" }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" className={`shrink-0 ${className}`} style={{ width: size, height: size, borderRadius: size * 15 / 64 }}>
      <defs>
        <linearGradient id={`oro${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ef4444" />
          <stop offset="1" stopColor="#dc2626" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="#0f172a" />
      <rect x="15" y="14" width="15" height="3.6" rx="1" fill={`url(#oro${id})`} />
      <rect x="15" y="46.4" width="15" height="3.6" rx="1" fill={`url(#oro${id})`} />
      <rect x="18" y="17.6" width="9" height="28.8" fill="#ffffff" />
      <rect x="20.6" y="19.5" width="1.2" height="25" fill="#0f172a" opacity=".25" />
      <rect x="23.2" y="19.5" width="1.2" height="25" fill="#0f172a" opacity=".25" />
      <path d="M30 15.8 H33.5 C43.6 15.8 50 23 50 32 C50 41 43.6 48.2 33.5 48.2 H30" fill="none" stroke="#ffffff" strokeWidth="4.6" strokeLinecap="square" />
    </svg>
  );
}

// Misma letra que el resto de la app (antes era una con remates, que no pegaba).
export const SERIF_MARCA = 'inherit';

export default function VantiaBrand({
  size = 44,
  showWordmark = true,
  theme = "light",
  subtitle,
  className = "",
}: VantiaBrandProps) {
  const isDark = theme === "dark";
  const titleClass = isDark ? "text-white" : "text-slate-900";
  const subtitleClass = isDark ? "text-slate-400" : "text-slate-500";

  return (
    <div className={`flex items-center gap-3 ${className}`.trim()}>
      <BrandMark size={size} className={isDark ? "ring-1 ring-white/15" : ""} />
      {showWordmark && (
        <div className="min-w-0">
          <p className={`font-extrabold tracking-tight leading-none ${titleClass}`} style={{ fontSize: Math.max(18, Math.round(size * 0.42)) }}>Dominica</p>
          {subtitle && (
            <p className={`text-[10.5px] font-semibold uppercase tracking-[0.22em] mt-1.5 leading-none ${subtitleClass}`}>
              {subtitle}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
