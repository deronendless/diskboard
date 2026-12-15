import type { CategoryId, MarkInput, NodeView, SnapshotMeta, Suggestions, TreeNode } from "../api";
import type { CleanIndex } from "../cleanable";
import { bytes, percent } from "../format";
import { t } from "../i18n";
import { Bands } from "./Bands";
import { Breadcrumb } from "./Breadcrumb";
import { CommandBlock } from "./CommandBlock";
import { DeniedList } from "./DeniedList";
import { DirTable } from "./DirTable";
import { FileList } from "./FileList";
import { CAT_SLOT, Squircle, hue } from "./Icon";

interface Props {
  snapshot: SnapshotMeta;
  view: NodeView;
  tree: TreeNode | null;
  suggestions: Suggestions;
  clean: CleanIndex;
  onOpen: (path: string) => void;
  onMark: (m: MarkInput) => void;
  onCategory: (c: CategoryId) => void;
}

const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

/** 数字和单位分开排：数字大、单位小 */
function Num({ n }: { n: number }) {
  const [v, u] = bytes(n).split(" ");
  return (
    <>
      {v}
      <small>{u}</small>
    </>
  );
}

export function DiskView({ snapshot: s, view, tree, suggestions, clean, onOpen, onMark, onCategory }: Props) {
  const used = s.volumeTotal - s.volumeFree;
  const isRoot = view.path === s.displayRoot;
  // 自定义扫描根时只显示最后一级，完整路径在面包屑里
  const rootLabel = s.displayRoot === "/" ? t.disk.root : s.displayRoot.replace(/\/$/, "").split("/").pop() || s.displayRoot;
  const label = isRoot ? rootLabel : view.node.name;

  return (
    <>
      <Breadcrumb view={view} onOpen={onOpen} />
      <section className="head">
        <div className="hero">
          {clean.total > 0 ? (
            <>
              <p className="eyebrow">{t.disk.canFree}</p>
              <h1 className="big">
                <Num n={clean.total} />
              </h1>
            </>
          ) : (
            <h1>{t.disk.noneFound}</h1>
          )}
        </div>
        <dl className="figs">
          <div className="st" style={{ "--h": hue(0) } as React.CSSProperties} title={t.disk.ofTotal(bytes(s.volumeTotal))}>
            <dt>{t.disk.used}</dt>
            <dd>
              <Num n={used} />
            </dd>
          </div>
          <div className="st" style={{ "--h": hue(2) } as React.CSSProperties} title={percent(s.volumeFree, s.volumeTotal)}>
            <dt>{t.disk.free}</dt>
            <dd>
              <Num n={s.volumeFree} />
            </dd>
          </div>
          <div className="st" style={{ "--h": hue(6) } as React.CSSProperties}>
            <dt>{t.disk.safe}</dt>
            <dd>
              <Num n={clean.safe} />
            </dd>
          </div>
        </dl>
      </section>

      <section className="chart">
        {tree ? (
          <Bands
            tree={tree}
            basePath={view.path}
            label={label}
            under={clean.under}
            onOpen={onOpen}
            onUp={isRoot ? undefined : () => onOpen(parentOf(view.path))}
          />
        ) : (
          <div className="bands placeholder" />
        )}
        <div className="key">
          <span>
            <i className="k-cl" aria-hidden>
              <i />
              <i />
            </i>
            {t.disk.legend}
          </span>
          <Uncounted snapshot={s} />
        </div>
      </section>

      <section className="below">
        <div>
          <h2 className="sec-h">{t.disk.inside(label)}</h2>
          <DirTable view={view} under={clean.under} onOpen={onOpen} onMark={onMark} />
          <FileList view={view} onMark={onMark} />
        </div>
        <div className="side">
          <Where suggestions={suggestions} onCategory={onCategory} />
        </div>
      </section>
    </>
  );
}

/** 空间去向：按分类汇总，浅色是占用，同色深的是其中能清理的 */
function Where({ suggestions, onCategory }: { suggestions: Suggestions; onCategory: (c: CategoryId) => void }) {
  const cats = [...suggestions.categories].filter((c) => c.size > 0).sort((a, b) => (a.id === "other" ? 1 : b.id === "other" ? -1 : b.size - a.size));
  const max = Math.max(1, ...cats.map((c) => c.size));
  return (
    <div className="block">
      <h2 className="sec-h">{t.disk.where}</h2>
      <ul className="cats">
        {cats.map((c) => {
          const cl = Math.min(c.cleanable, c.size);
          return (
            <li key={c.id} style={{ "--h": hue(CAT_SLOT[c.id]) } as React.CSSProperties}>
              <button onClick={() => onCategory(c.id)} title={cl > 0 ? t.categories.cleanable(bytes(cl)) : undefined}>
                <Squircle name={c.id} color={hue(CAT_SLOT[c.id])} size={22} />
                <span>{t.categories[c.id]}</span>
                <span className="c-b">
                  <i style={{ width: `${(c.size / max) * 100}%` }}>
                    <i style={{ width: `${(cl / c.size) * 100}%` }} />
                  </i>
                </span>
                <b>{bytes(c.size)}</b>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 层带只画扫描到的部分；其余空间折叠成一行，展开看原因 */
function Uncounted({ snapshot: s }: { snapshot: SnapshotMeta }) {
  const unread = Math.max(0, s.volumeUsed - s.size);
  const other = Math.max(0, s.volumeTotal - s.volumeUsed - s.volumeFree);
  return (
    <details className="uncounted">
      <summary>{t.disk.uncounted(bytes(unread + other))}</summary>
      <div className="pop">
        <p>{t.disk.uncountedBody(bytes(unread), bytes(other))}</p>
        <ul className="reasons">
          {s.denied > 0 && <li>{t.overview.deniedDirs(s.denied)}</li>}
          <li>{s.localSnapshots > 0 ? t.overview.localSnapshots(s.localSnapshots) : t.overview.noLocalSnapshots}</li>
          <li>{t.overview.systemProtected}</li>
        </ul>
        {s.denied > 0 && <DeniedList snapshotId={s.id} count={s.denied} />}
        {s.localSnapshots > 0 && (
          <>
            <p className="note">{t.overview.snapshotsHint}</p>
            <CommandBlock command="tmutil deletelocalsnapshots /" />
          </>
        )}
        <p className="note">{t.overview.cloneNote}</p>
      </div>
    </details>
  );
}
