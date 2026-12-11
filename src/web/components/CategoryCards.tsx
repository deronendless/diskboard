import type { CategoryId, Suggestions } from "../api";
import { bytes, count } from "../format";
import { t } from "../i18n";

/** 分类汇总卡片：每类的占用和可清理量，点击跳到该分类的清理建议 */
export function CategoryCards({
  suggestions,
  denied,
  onOpen,
}: {
  suggestions: Suggestions;
  denied: number;
  onOpen: (category: CategoryId) => void;
}) {
  const cats = [...suggestions.categories].sort((a, b) => {
    // 「其他」固定放最后
    if (a.id === "other") return 1;
    if (b.id === "other") return -1;
    return b.size - a.size;
  });
  return (
    <section className="card">
      <div className="overview-head">
        <h2>{t.categories.title}</h2>
        <span className="muted small">{t.categories.hint}</span>
      </div>
      <div className="cat-grid">
        {cats.map((c) => (
          <button key={c.id} className="cat-card" onClick={() => onOpen(c.id)}>
            <span className="cat-name">{t.categories[c.id]}</span>
            <span className="cat-size">{bytes(c.size)}</span>
            <span className={c.cleanable > 0 ? "cat-clean" : "cat-clean muted"}>
              {/* 分类按最内层归属、可清理按匹配目录整体计，口径略有差别，显示时不超过分类总量 */}
              {c.cleanable > 0 ? t.categories.cleanable(bytes(Math.min(c.cleanable, c.size))) : "—"}
            </span>
          </button>
        ))}
        <div className="cat-card static">
          <span className="cat-name">🔒 {t.categories.denied}</span>
          <span className="cat-size">{t.categories.deniedValue(count(denied))}</span>
          <span className="cat-clean muted">{t.table.unknownSize}</span>
        </div>
      </div>
    </section>
  );
}
