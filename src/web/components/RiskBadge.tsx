import type { Risk } from "../api";
import { t } from "../i18n";
import { RiskIcon } from "./Icon";

/** 风险等级：状态色只用在图标上，文字保持正文色，颜色不单独承载含义 */
export function RiskBadge({ risk, compact = false }: { risk: Risk; compact?: boolean }) {
  return (
    <span className={`risk risk-${risk}`} title={t.risk[risk]}>
      <RiskIcon risk={risk} />
      {compact ? <span className="sr-only">{t.risk[risk]}</span> : <span className="risk-label">{t.risk[risk]}</span>}
    </span>
  );
}
