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
export function BrandMark({ size = 44 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" className="shrink-0" style={{ width: size, height: size }}>
      <defs>
        <linearGradient id={`oro${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d7c08a" />
          <stop offset="1" stopColor="#a8853d" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="#1e2f45" />
      <rect x="15" y="14" width="15" height="3.6" rx="1" fill={`url(#oro${id})`} />
      <rect x="15" y="46.4" width="15" height="3.6" rx="1" fill={`url(#oro${id})`} />
      <rect x="18" y="17.6" width="9" height="28.8" fill="#f7f2e8" />
      <rect x="20.6" y="19.5" width="1.2" height="25" fill="#1e2f45" opacity=".35" />
      <rect x="23.2" y="19.5" width="1.2" height="25" fill="#1e2f45" opacity=".35" />
      <path d="M30 15.8 H33.5 C43.6 15.8 50 23 50 32 C50 41 43.6 48.2 33.5 48.2 H30" fill="none" stroke="#f7f2e8" strokeWidth="4.6" strokeLinecap="square" />
    </svg>
  );
}

export const SERIF_MARCA = '"Cormorant Garamond", Garamond, "Times New Roman", Georgia, serif';

export default function VantiaBrand({
  size = 44,
  showWordmark = true,
  theme = "light",
  subtitle,
  className = "",
}: VantiaBrandProps) {
  const isDark = theme === "dark";
  const titleClass = isDark ? "text-white" : "text-[#1e2f45]";
  const subtitleClass = isDark ? "text-[#d7c08a]" : "text-[#8b6a2b]";

  return (
    <div className={`flex items-center gap-3 ${className}`.trim()}>
      <BrandMark size={size} />
      {showWordmark && (
        <div className="min-w-0">
          <p className={`font-semibold leading-none ${titleClass}`} style={{ fontFamily: SERIF_MARCA, fontSize: Math.max(20, Math.round(size * 0.48)) }}>Dominica</p>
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
