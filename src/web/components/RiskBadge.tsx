import type { Risk } from "../api";
import { t } from "../i18n";

const ICONS: Record<Risk, string> = { safe: "✓", caution: "!", danger: "✕", info: "i" };

/** 风险等级：状态色只用在图标上，文字保持正文色，颜色不单独承载含义 */
export function RiskBadge({ risk, compact = false }: { risk: Risk; compact?: boolean }) {
  return (
    <span className={`risk risk-${risk}`} title={t.risk[risk]}>
      <span className="risk-icon" aria-hidden>
        {ICONS[risk]}
      </span>
      {!compact && <span className="risk-label">{t.risk[risk]}</span>}
      {compact && <span className="sr-only">{t.risk[risk]}</span>}
    </span>
  );
}
