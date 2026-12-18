/**
 * 规则引擎：把 YAML 规则套到某次快照上，得到清理建议和分类汇总。
 *
 * - 清理建议：按规则顺序匹配，先匹配的规则优先；同一路径、或已被匹配路径的祖先/子孙，不再重复列出
 * - 分类汇总：所有规则（含 info）的目录都参与，字节归属到最内层的匹配（innermost wins）
 */
import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import YAML from "yaml";
import defaultRulesText from "./default-rules.yaml" with { type: "text" };
import type { DirRow, FileRow } from "./store";

export type Risk = "safe" | "caution" | "danger" | "info";
export type CategoryId = "cache" | "dev" | "sdk" | "apps" | "media" | "docs" | "system" | "other";
export const CATEGORY_IDS: CategoryId[] = ["cache", "dev", "sdk", "apps", "media", "docs", "system", "other"];

export interface Rule {
  id: string;
  name: string;
  category: CategoryId;
  risk: Risk;
  description?: string;
  paths?: string[];
  exclude?: string[];
  files?: { under: string[]; ext?: string[]; olderThanDays?: number; by?: "mtime" | "atime" };
  minSize?: number;
  olderThanDays?: number;
  /** olderThanDays 按这个文件（相对匹配到的目录，例如 device.plist）的修改时间算，而不是整个目录里最新的修改时间 */
  ageFrom?: string;
  /** 显示名：从匹配目录里的 XML plist 读一个字符串键，例如模拟器的 device.plist 里的 name */
  label?: { file: string; key: string };
  /** 这些路径（相对匹配到的目录，例如 ../Cargo.toml、pyvenv.cfg）都存在才算匹配 */
  requires?: string[];
  /** 匹配 git worktree：从主仓库 .git/worktrees/ 里登记的位置找，命令里可以用 {repo} 表示主仓库 */
  worktrees?: boolean;
  cleanup: "trash" | "command" | "none";
  command?: string;
  /** 命令能腾出多少：all 是整项都会删掉，some 是只删一部分（例如 prune 只删没人用的），要运行后才知道 */
  frees?: "all" | "some";
  /** 每一项的命令要用的 ID 和显示名从这里查，命令里用 {id}，例如模拟器运行时、pnpm 的版本 */
  resolve?: string;
  hint?: string;
  /** 英文界面用的名称、说明和补充说明；没写的字段沿用上面的 */
  en?: { name?: string; description?: string; hint?: string };
}

export interface RuleMatch {
  ruleId: string;
  path: string;
  name: string;
  kind: "dir" | "file";
  size: number;
  mtime: number;
  files: number;
  /** 当前用户拥有，可以移到废纸篓 */
  owned: boolean;
  /** 展开占位符后的命令 */
  command?: string;
  /** 比目录名更好认的名字，例如模拟器的设备名 */
  label?: string;
}

export interface CategorySummary {
  id: CategoryId;
  size: number;
  /** 该分类下 safe + caution 建议的总大小 */
  cleanable: number;
}

export interface Evaluation {
  rules: Rule[];
  matches: RuleMatch[];
  categories: CategorySummary[];
  /** 扫描到的总量里没有任何规则覆盖的部分 */
  uncategorized: number;
}

/** 规则需要从快照读取的数据（SnapshotReader 实现了它，测试里可以替换） */
export interface RuleSource {
  meta: { rootId: number | null; displayRoot: string };
  dir(id: number): DirRow | null;
  children(id: number, limit?: number): DirRow[];
  child(parentId: number, name: string): DirRow | null;
  dirsNamed(name: string): DirRow[];
  filesAtLeast(minSize: number): FileRow[];
}

export interface EvalContext {
  home: string;
  now: number;
  /** 默认用 lstat 检查文件是否还在、是否归当前用户 */
  stat?: (path: string) => { uid: number; mtimeMs?: number } | null;
  /** 读小文本文件（worktree 的 gitdir、locked），不存在时返回 null；默认读磁盘 */
  readText?: (path: string) => string | null;
  uid?: number;
  /** 按 resolve 查每一项的 ID 和显示名；查不到返回 null，这一项就没有命令 */
  lookup?: (kind: string, path: string) => { id: string; label?: string } | null;
}

const MAX_MATCHES_PER_RULE = 500;
const DAY = 86_400_000;

// ---------- 解析 ----------

export function parseSize(v: unknown): number | undefined {
  if (v == null) return undefined;
  if (typeof v === "number") return v;
  const m = /^\s*([\d.]+)\s*(B|KB|MB|GB|TB)?\s*$/i.exec(String(v));
  if (!m) throw new Error(`can't parse size: ${v}`);
  const units: Record<string, number> = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };
  return Number(m[1]) * units[(m[2] ?? "B").toUpperCase()]!;
}

/** 从 XML plist 里取 <key>key</key> 后面紧跟的 <string> */
export function plistString(xml: string | null, key: string): string | undefined {
  if (!xml) return undefined;
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = xml.match(new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`));
  if (!m) return undefined;
  return m[1]!
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
    .trim() || undefined;
}

function normalizeRule(raw: any): Rule {
  if (!raw?.id || !raw?.name) throw new Error(`rule needs an id and a name: ${JSON.stringify(raw)}`);
  if (!CATEGORY_IDS.includes(raw.category)) throw new Error(`rule ${raw.id}: invalid category: ${raw.category}`);
  if (!["safe", "caution", "danger", "info"].includes(raw.risk)) throw new Error(`rule ${raw.id}: invalid risk: ${raw.risk}`);
  if (!raw.paths && !raw.files && !raw.worktrees) throw new Error(`rule ${raw.id}: needs paths, files or worktrees`);
  const cleanup = raw.cleanup ?? "none";
  if (!["trash", "command", "none"].includes(cleanup)) throw new Error(`rule ${raw.id}: invalid cleanup: ${cleanup}`);
  return {
    id: String(raw.id),
    name: String(raw.name),
    category: raw.category,
    risk: raw.risk,
    description: raw.description,
    paths: raw.paths?.map(String),
    exclude: raw.exclude?.map(String),
    files: raw.files
      ? {
          under: (raw.files.under ?? []).map(String),
          ext: raw.files.ext?.map((e: string) => String(e).toLowerCase()),
          olderThanDays: raw.files.olderThanDays,
          by: raw.files.by ?? "mtime",
        }
      : undefined,
    minSize: parseSize(raw.minSize),
    olderThanDays: raw.olderThanDays,
    ageFrom: raw.ageFrom == null ? undefined : String(raw.ageFrom),
    label: raw.label?.file && raw.label?.key ? { file: String(raw.label.file), key: String(raw.label.key) } : undefined,
    requires: raw.requires == null ? undefined : [raw.requires].flat().map(String),
    worktrees: raw.worktrees === true ? true : undefined,
    // danger 和 info 规则永远不提供清理动作
    cleanup: raw.risk === "danger" || raw.risk === "info" ? "none" : cleanup,
    command: raw.command,
    frees: raw.frees === "some" ? "some" : raw.frees === "all" || cleanup !== "none" ? "all" : undefined,
    resolve: raw.resolve == null ? undefined : String(raw.resolve),
    hint: raw.hint,
    en: raw.en
      ? {
          name: raw.en.name == null ? undefined : String(raw.en.name),
          description: raw.en.description == null ? undefined : String(raw.en.description),
          hint: raw.en.hint == null ? undefined : String(raw.en.hint),
        }
      : undefined,
  };
}

/** 解析规则文本；overrides 中 id 相同的覆盖前者，disabled: true 删除 */
export function parseRules(...texts: string[]): Rule[] {
  const byId = new Map<string, any>();
  for (const text of texts) {
    const doc = YAML.parse(text) ?? {};
    for (const raw of doc.rules ?? []) {
      if (raw?.disabled) byId.delete(String(raw.id));
      else byId.set(String(raw.id), raw);
    }
  }
  return [...byId.values()].map(normalizeRule);
}

export function userRulesPath(dataDir: string) {
  return join(dataDir, "rules.yaml");
}

/** 内置规则 + 用户规则；返回规则和用于缓存失效的版本号 */
export function loadRules(dataDir: string): { rules: Rule[]; version: string; error?: string } {
  const p = userRulesPath(dataDir);
  if (!existsSync(p)) return { rules: parseRules(defaultRulesText), version: "default" };
  const version = String(statSync(p).mtimeMs);
  try {
    return { rules: parseRules(defaultRulesText, readFileSync(p, "utf8")), version };
  } catch (e) {
    return { rules: parseRules(defaultRulesText), version, error: (e as Error).message };
  }
}

// ---------- 路径模式 ----------

export function expandHome(pattern: string, home: string): string {
  if (pattern === "~") return home;
  if (pattern.startsWith("~/")) return home + pattern.slice(1);
  return pattern;
}

/** 单引号转义，生成可以直接粘贴到 shell 的路径 */
export const shellQuote = (p: string) => `'${p.replaceAll("'", "'\\''")}'`;

const hasGlob = (s: string) => /[*?]/.test(s);
const escapeRe = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");

/** 路径模式转正则：** 任意深度，* 和 ? 不跨 /；结尾的 /** 也匹配目录本身 */
export function globToRegExp(pattern: string): RegExp {
  let p = pattern;
  let tail = "";
  if (p.endsWith("/**")) {
    p = p.slice(0, -3);
    tail = "(?:/.*)?";
  }
  const body = p
    .split("**")
    .map((part) => part.split("*").map((s) => escapeRe(s).replace(/\?/g, "[^/]")).join("[^/]*"))
    .join(".*");
  return new RegExp(`^${body}${tail}$`);
}

const nameRegExp = (seg: string) => globToRegExp(seg);

// ---------- 求值 ----------

export function evaluate(src: RuleSource, rules: Rule[], ctx: EvalContext): Evaluation {
  const rootId = src.meta.rootId;
  if (rootId == null) return { rules, matches: [], categories: [], uncategorized: 0 };
  const root = src.dir(rootId)!;
  const displayRoot = src.meta.displayRoot === "/" ? "" : src.meta.displayRoot.replace(/\/$/, "");
  const uid = ctx.uid ?? process.getuid?.() ?? -1;
  const stat =
    ctx.stat ??
    ((p: string) => {
      try {
        return lstatSync(p);
      } catch {
        return null;
      }
    });

  // 目录行和路径都做缓存：一次求值里会反复查祖先
  const rowCache = new Map<number, DirRow | null>([[rootId, root]]);
  const rowOf = (id: number) => {
    if (!rowCache.has(id)) rowCache.set(id, src.dir(id));
    return rowCache.get(id)!;
  };
  const pathCache = new Map<number, string>([[rootId, displayRoot || "/"]]);
  const pathOf = (id: number): string => {
    const hit = pathCache.get(id);
    if (hit) return hit;
    const row = rowOf(id)!;
    const parent = row.parentId == null ? "" : pathOf(row.parentId);
    const p = `${parent === "/" ? "" : parent}/${row.name}`;
    pathCache.set(id, p);
    return p;
  };

  /** 把目录模式解析成快照里的目录 */
  const resolveDirs = (pattern: string): DirRow[] => {
    const abs = expandHome(pattern, ctx.home);
    let rel = abs;
    if (displayRoot) {
      if (!abs.startsWith(displayRoot + "/") && abs !== displayRoot) return [];
      rel = abs.slice(displayRoot.length);
    }
    const segs = rel.split("/").filter(Boolean);
    const star = segs.indexOf("**");
    const walk = (start: DirRow[], list: string[]) => {
      let nodes = start;
      for (const seg of list) {
        const next: DirRow[] = [];
        for (const n of nodes) {
          if (hasGlob(seg)) {
            const re = nameRegExp(seg);
            for (const c of src.children(n.id, 1_000_000)) if (re.test(c.name)) next.push(c);
          } else {
            const c = src.child(n.id, seg);
            if (c) next.push(c);
          }
        }
        nodes = next;
      }
      nodes.forEach((n) => rowCache.set(n.id, n));
      return nodes;
    };
    if (star < 0) return walk([root], segs);

    const bases = new Set(walk([root], segs.slice(0, star)).map((n) => n.id));
    const tail = segs.slice(star + 1);
    if (tail.length !== 1 || hasGlob(tail[0]!)) throw new Error(`only one fixed folder name is allowed after **: ${pattern}`);
    const name = tail[0]!;
    const out: DirRow[] = [];
    for (const cand of src.dirsNamed(name)) {
      rowCache.set(cand.id, cand);
      let inBase = false;
      let nested = false;
      for (let id = cand.parentId; id != null; ) {
        const row = rowOf(id);
        if (!row) break;
        if (row.name === name) nested = true;
        if (bases.has(id)) {
          inBase = true;
          break;
        }
        id = row.parentId;
      }
      if (inBase && !nested) out.push(cand);
    }
    return out;
  };

  const readText =
    ctx.readText ??
    ((p: string) => {
      try {
        return readFileSync(p, "utf8");
      } catch {
        return null;
      }
    });

  /**
   * 找出所有 git worktree：主仓库的 .git/worktrees/<名字>/gitdir 里写着 worktree 的位置（…/.git），
   * 裸仓库则是 <仓库>/worktrees/<名字>/gitdir。加了锁（locked 文件）的跳过。
   */
  let worktreeCache: { row: DirRow; repo: string }[] | null = null;
  const worktreeDirs = () => {
    if (worktreeCache) return worktreeCache;
    const out: { row: DirRow; repo: string }[] = [];
    const seen = new Set<number>();
    for (const wt of src.dirsNamed("worktrees")) {
      rowCache.set(wt.id, wt);
      if (wt.parentId == null) continue;
      const parent = rowOf(wt.parentId);
      if (!parent) continue;
      const parentPath = pathOf(parent.id);
      const repo = parent.name === ".git" ? parentPath.slice(0, parentPath.lastIndexOf("/")) || "/" : parentPath;
      const wtPath = pathOf(wt.id);
      for (const entry of src.children(wt.id, 10_000)) {
        const gitdir = readText(`${wtPath}/${entry.name}/gitdir`)?.trim();
        if (!gitdir || !gitdir.endsWith("/.git")) continue;
        if (readText(`${wtPath}/${entry.name}/locked`) != null) continue;
        const dir = gitdir.slice(0, -"/.git".length);
        if (!dir.startsWith("/") || /[*?]/.test(dir)) continue;
        for (const row of resolveDirs(dir)) {
          if (seen.has(row.id)) continue;
          seen.add(row.id);
          out.push({ row, repo });
        }
      }
    }
    return (worktreeCache = out);
  };

  const excludes = (rule: Rule) => (rule.exclude ?? []).map((e) => globToRegExp(expandHome(e, ctx.home)));
  const isExcluded = (res: RegExp[], p: string) => res.some((re) => re.test(p));

  // ---- 清理建议 ----
  const matches: RuleMatch[] = [];
  const claimed = new Set<string>(); // 已匹配的路径
  const dangerClaimed = new Set<string>(); // 其中来自危险规则的
  const claimedAncestors = new Set<string>(); // 已匹配路径的所有祖先
  const ancestorsOf = (p: string) => {
    const out: string[] = [];
    for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) out.push(p.slice(0, i));
    return out;
  };
  /** inDanger：允许落在危险规则目录里面（worktree 用 git 命令清理，git 会拒绝删有改动的） */
  const claim = (m: RuleMatch, risk: Risk, inDanger = false) => {
    if (claimed.has(m.path) || claimedAncestors.has(m.path)) return false;
    if (ancestorsOf(m.path).some((a) => claimed.has(a) && !(inDanger && dangerClaimed.has(a)))) return false;
    claimed.add(m.path);
    if (risk === "danger") dangerClaimed.add(m.path);
    ancestorsOf(m.path).forEach((a) => claimedAncestors.add(a));
    return true;
  };
  const expand = (cmd: string | undefined, path: string, name: string, repo?: string, id?: string) =>
    cmd
      ?.replaceAll("{path}", shellQuote(path))
      .replaceAll("{parent}", shellQuote(path.slice(0, path.lastIndexOf("/")) || "/"))
      .replaceAll("{name}", name)
      .replaceAll("{id}", id ?? "{id}")
      .replaceAll("{repo}", repo ? shellQuote(repo) : "{repo}");

  for (const rule of rules) {
    if (rule.risk === "info") continue;
    const ex = excludes(rule);
    const minSize = rule.minSize ?? 0;
    let found: (RuleMatch & { repo?: string })[] = [];

    if (rule.files) {
      const f = rule.files;
      const under = f.under.map((u) => expandHome(u, ctx.home));
      const cutoff = f.olderThanDays != null ? ctx.now - f.olderThanDays * DAY : Infinity;
      for (const file of src.filesAtLeast(Math.max(minSize, 1))) {
        const lower = file.name.toLowerCase();
        if (f.ext && !f.ext.some((e) => lower.endsWith(e))) continue;
        const time = f.by === "atime" ? file.atime : file.mtime;
        if (time > cutoff) continue;
        const dirPath = pathOf(file.dirId);
        const path = `${dirPath === "/" ? "" : dirPath}/${file.name}`;
        if (!under.some((u) => path.startsWith(u + "/"))) continue;
        if (isExcluded(ex, path)) continue;
        found.push({ ruleId: rule.id, path, name: file.name, kind: "file", size: file.size, mtime: file.mtime, files: 1, owned: false });
      }
    } else if (rule.worktrees) {
      const cutoff = rule.olderThanDays != null ? ctx.now - rule.olderThanDays * DAY : Infinity;
      for (const { row: d, repo } of worktreeDirs()) {
        if (d.size < minSize || d.mtime > cutoff) continue;
        const path = pathOf(d.id);
        if (isExcluded(ex, path)) continue;
        found.push({ ruleId: rule.id, path, name: d.name, kind: "dir", size: d.size, mtime: d.mtime, files: d.files, owned: false, repo });
      }
    } else {
      // ageFrom 的时间要等下面 stat 时才知道，这里先不按时间过滤
      const cutoff = rule.olderThanDays != null && !rule.ageFrom ? ctx.now - rule.olderThanDays * DAY : Infinity;
      for (const pattern of rule.paths ?? []) {
        for (const d of resolveDirs(pattern)) {
          if (d.size < minSize || d.mtime > cutoff) continue;
          const path = pathOf(d.id);
          if (isExcluded(ex, path)) continue;
          found.push({ ruleId: rule.id, path, name: d.name, kind: "dir", size: d.size, mtime: d.mtime, files: d.files, owned: false });
        }
      }
    }

    found.sort((a, b) => b.size - a.size);
    let kept = 0;
    for (const m of found) {
      if (kept >= MAX_MATCHES_PER_RULE) break;
      const st = stat(m.path);
      if (!st) continue; // 扫描之后已经不在了
      if (rule.requires && !rule.requires.every((r) => stat(join(m.path, r)))) continue;
      if (rule.ageFrom && rule.olderThanDays != null) {
        const t = stat(join(m.path, rule.ageFrom))?.mtimeMs ?? m.mtime;
        if (t > ctx.now - rule.olderThanDays * DAY) continue;
        m.mtime = t;
      }
      if (!claim(m, rule.risk, rule.worktrees)) continue;
      m.owned = st.uid === uid;
      const found = rule.resolve ? ctx.lookup?.(rule.resolve, m.path) ?? null : null;
      if (rule.cleanup === "command" && (!rule.resolve || found)) m.command = expand(rule.command, m.path, m.name, m.repo, found?.id);
      if (found?.label) m.label = found.label;
      if (rule.label) {
        const label = plistString(readText(join(m.path, rule.label.file)), rule.label.key);
        if (label) m.label = label;
      }
      delete m.repo;
      matches.push(m);
      kept++;
    }
  }

  // ---- 分类汇总（innermost wins） ----
  const classified = new Map<string, { size: number; category: CategoryId }>();
  for (const rule of rules) {
    const dirs = rule.worktrees ? worktreeDirs().map((w) => w.row) : (rule.paths ?? []).flatMap((pattern) => resolveDirs(pattern));
    for (const d of dirs) {
      const p = pathOf(d.id);
      if (!classified.has(p)) classified.set(p, { size: d.size, category: rule.category });
    }
  }
  const exclusive = new Map<string, number>();
  for (const [p, v] of classified) exclusive.set(p, (exclusive.get(p) ?? 0) + v.size);
  for (const [p, v] of classified) {
    const parent = ancestorsOf(p).find((a) => classified.has(a));
    if (parent) exclusive.set(parent, exclusive.get(parent)! - v.size);
  }
  const sums = new Map<CategoryId, number>(CATEGORY_IDS.map((c) => [c, 0]));
  let categorized = 0;
  for (const [p, v] of classified) {
    const ex = Math.max(0, exclusive.get(p)!);
    sums.set(v.category, sums.get(v.category)! + ex);
    categorized += ex;
  }
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const cleanable = new Map<CategoryId, number>(CATEGORY_IDS.map((c) => [c, 0]));
  for (const m of matches) {
    const r = ruleById.get(m.ruleId)!;
    if (r.risk === "safe" || r.risk === "caution") cleanable.set(r.category, cleanable.get(r.category)! + m.size);
  }
  const uncategorized = Math.max(0, root.size - categorized);
  sums.set("other", sums.get("other")! + uncategorized);

  return {
    rules,
    matches,
    categories: CATEGORY_IDS.map((id) => ({ id, size: sums.get(id)!, cleanable: cleanable.get(id)! })),
    uncategorized,
  };
}

export const defaultContext = (): EvalContext => ({ home: homedir(), now: Date.now() });
