import type { CategoryId, Risk } from "../api";

/** 界面里用到的小图标，全部用 currentColor 着色 */
type Name = "mark" | "marked" | "lock" | "close" | "chevron" | "finder" | "up" | "down" | Glyph;

const PATHS = {
  // 书签：空心是未标记，实心是已标记
  mark: <path d="M4.5 2.5h7v11l-3.5-2.6-3.5 2.6z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />,
  marked: <path d="M4.5 2.5h7v11l-3.5-2.6-3.5 2.6z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />,
  lock: (
    <>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" fill="currentColor" />
      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </>
  ),
  close: <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />,
  chevron: <path d="M6 3.5l4.5 4.5L6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />,
  finder: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 3v10" stroke="currentColor" strokeWidth="1.3" />
    </>
  ),
  up: <path d="M8 13V3.5M4 7.5l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />,
  down: <path d="M8 3v9.5M4 8.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />,
} as Record<Name, React.ReactNode>;

/** 线条图标：导航和分类用 */
type Glyph = "disk" | "broom" | "clock" | "folder" | "trash" | CategoryId;
const STROKE: Record<Glyph, string> = {
  disk: "M2 4.5a1.5 1.5 0 0 1 1.5-1.5h9A1.5 1.5 0 0 1 14 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5zM2 9h12M11.5 11h.01",
  broom: "M10.5 1.5 7.8 7M4.5 7.5h6.3l1.7 7H2.8zM6.3 10.5v4M9 10.5v4",
  clock: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 4.8V8l2.2 1.4",
  folder: "M1.8 4.5a1 1 0 0 1 1-1h3.4l1.5 1.5h5.5a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z",
  trash: "M2.5 4.5h11M6 4.5V2.8h4v1.7M4 4.5l.8 9.2h6.4l.8-9.2",
  dev: "M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5",
  apps: "M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z",
  cache: "M8 2l6 3-6 3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3",
  sdk: "M5 1.5h6a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM7 12.2h2",
  system:
    "M8 5.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
  media: "M2.5 3.5h11v9h-11zM2.5 10.5l3-3 3 3 2-2 3 3",
  docs: "M4 1.5h5l3 3v10H4zM9 1.5v3h3",
  other: "M4 8h.01M8 8h.01M12 8h.01",
};
for (const [k, d] of Object.entries(STROKE)) {
  PATHS[k as Glyph] = (
    <path d={d} fill="none" stroke="currentColor" strokeWidth={k === "other" ? 3 : 1.6} strokeLinecap="round" strokeLinejoin="round" />
  );
}

/** 分类的固定配色序号：顺序和色板一致，相邻两色过了色弱校验 */
export const CAT_SLOT: Record<CategoryId, number> = { dev: 0, apps: 1, cache: 2, sdk: 3, system: 4, media: 5, docs: 6, other: 7 };
/** 第 i 种颜色；超过 7 的都归到灰色「其他」 */
export const hue = (i: number) => `var(--s${Math.min(Math.max(i, 0), 7)})`;

/** 彩色圆角方块里的白色图标，像 App 图标 */
export function Squircle({ name, color, size = 28 }: { name: Glyph; color: string; size?: number }) {
  return (
    <span className="sq" style={{ "--c": color, width: size, height: size } as React.CSSProperties} aria-hidden>
      <Icon name={name} size={Math.round(size * 0.56)} />
    </span>
  );
}

export function Icon({ name, size = 16, className }: { name: Name; size?: number; className?: string }) {
  return (
    <svg className={`icon ${className ?? ""}`} viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

/** 风险图标：三种形状不同，色弱和打印时也分得清 */
export function RiskIcon({ risk, size = 14 }: { risk: Risk; size?: number }) {
  const ink = "var(--risk-ink)";
  return (
    <svg className={`ri ri-${risk}`} viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      {risk === "safe" && (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M4.8 8.2l2.1 2.1 4.3-4.4" stroke={ink} strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {risk === "caution" && (
        <>
          <path d="M8 1.5l6.8 12.3H1.2z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" />
          <path d="M8 6v3.6" stroke={ink} strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="8" cy="11.7" r="1" fill={ink} />
        </>
      )}
      {risk === "danger" && (
        <>
          <path d="M5 1h6l4 4v6l-4 4H5l-4-4V5z" fill="currentColor" />
          <path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke={ink} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}
      {risk === "info" && (
        <>
          <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="currentColor" />
          <path d="M8 7.2v4" stroke={ink} strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="8" cy="4.9" r="1" fill={ink} />
        </>
      )}
    </svg>
  );
}
