// Google Material Symbols (Rounded), loaded from Google Fonts in the root layout.
// Browse names at https://fonts.google.com/icons — pass the ligature name, e.g. <Icon name="person_add" />.
export function Icon({ name, size = 24, filled = false, className = "" }: { name: string; size?: number; filled?: boolean; className?: string }) {
  return <span aria-hidden="true" className={`material-symbols-rounded ${className}`}
    style={{ fontSize: size, fontVariationSettings: `"FILL" ${filled ? 1 : 0}, "wght" 400, "GRAD" 0, "opsz" ${Math.min(48, Math.max(20, size))}` }}>{name}</span>;
}
