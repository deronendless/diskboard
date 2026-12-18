import { describe, expect, test } from "bun:test";
import { evaluate, globToRegExp, parseRules, parseSize, plistString, type RuleSource } from "../src/server/rules";
import { checkTrashTarget, readOnlyFix, readOnlyParts } from "../src/server/cleaner";
import defaultRulesText from "../src/server/default-rules.yaml" with { type: "text" };
import { isNvmDefault, pnpmMajor, systemLookup } from "../src/server/lookups";
import type { DirRow, FileRow } from "../src/server/store";

const HOME = "/Users/me";
const NOW = Date.UTC(2026, 11, 1);
const DAY = 86_400_000;
const MB = 1e6;

/** 用嵌套对象描述目录树：{ 名字: [大小, mtime 距今天数, 子目录] } */
type Spec = { [name: string]: [number, number, Spec?] };

function fakeSource(spec: Spec, files: Array<{ dir: string; name: string; size: number; ageDays: number; atimeDays?: number }> = []): RuleSource {
  const rows = new Map<number, DirRow>();
  const byPath = new Map<string, number>();
  let nextId = 1;
  const add = (parentId: number | null, name: string, size: number, age: number, path: string) => {
    const id = nextId++;
    rows.set(id, { id, parentId, name, size, apparent: size, files: 0, dirs: 0, mtime: NOW - age * DAY, denied: false, deniedCount: 0 });
    byPath.set(path, id);
    return id;
  };
  const walk = (parentId: number, parentPath: string, s: Spec) => {
    for (const [name, [size, age, kids]] of Object.entries(s)) {
      const path = `${parentPath === "/" ? "" : parentPath}/${name}`;
      const id = add(parentId, name, size, age, path);
      if (kids) walk(id, path, kids);
    }
  };
  const rootId = add(null, "/", 0, 0, "/");
  walk(rootId, "/", spec);
  rows.get(rootId)!.size = [...rows.values()].filter((r) => r.parentId === rootId).reduce((s, r) => s + r.size, 0);
  const fileRows: FileRow[] = files.map((f) => ({
    dirId: byPath.get(f.dir)!,
    name: f.name,
    size: f.size,
    apparent: f.size,
    mtime: NOW - f.ageDays * DAY,
    atime: NOW - (f.atimeDays ?? f.ageDays) * DAY,
  }));
  return {
    meta: { rootId, displayRoot: "/" },
    dir: (id) => rows.get(id) ?? null,
    children: (id) => [...rows.values()].filter((r) => r.parentId === id).sort((a, b) => b.size - a.size),
    child: (pid, name) => [...rows.values()].find((r) => r.parentId === pid && r.name === name) ?? null,
    dirsNamed: (name) => [...rows.values()].filter((r) => r.name === name),
    filesAtLeast: (min) => fileRows.filter((f) => f.size >= min),
  };
}

const ctx = { home: HOME, now: NOW, uid: 501, stat: () => ({ uid: 501 }) };

const tree: Spec = {
  Users: [900 * MB, 0, {
    me: [900 * MB, 0, {
      Library: [300 * MB, 0, {
        Caches: [120 * MB, 0, {
          Homebrew: [50 * MB, 0],
          "com.foo": [60 * MB, 0],
          tiny: [1 * MB, 0],
        }],
        "Application Support": [150 * MB, 0, {
          "Docker-upgrade-backup-01": [100 * MB, 10],
          Claude: [50 * MB, 0],
        }],
      }],
      Projects: [500 * MB, 0, {
        old: [200 * MB, 90, { node_modules: [190 * MB, 90, { pkg: [100 * MB, 90, { node_modules: [50 * MB, 90] }] }] }],
        fresh: [200 * MB, 1, { node_modules: [190 * MB, 1] }],
      }],
      ".claude": [80 * MB, 0],
      Downloads: [20 * MB, 0],
    }],
  }],
};

const rulesYaml = `
rules:
  - id: ai
    name: AI
    category: dev
    risk: danger
    paths: [~/.claude, ~/Library/Application Support/Claude]
  - id: brew
    name: Homebrew
    category: cache
    risk: safe
    paths: [~/Library/Caches/Homebrew]
    cleanup: command
    command: brew cleanup
  - id: caches
    name: 缓存
    category: cache
    risk: safe
    paths: [~/Library/Caches/*]
    minSize: 10MB
    cleanup: trash
  - id: backup
    name: 备份
    category: apps
    risk: caution
    paths: [~/Library/Application Support/*-upgrade-backup-*]
    cleanup: trash
  - id: nm
    name: node_modules
    category: dev
    risk: safe
    paths: [~/**/node_modules]
    exclude: [~/Library/**]
    olderThanDays: 30
    cleanup: trash
  - id: installers
    name: 安装包
    category: docs
    risk: safe
    files: { under: [~/Downloads], ext: [.dmg], olderThanDays: 30 }
    cleanup: trash
  - id: class-docs
    name: 文档
    category: docs
    risk: info
    paths: [~/Downloads]
`;

describe("解析", () => {
  test("大小单位按十进制", () => {
    expect(parseSize("10MB")).toBe(10e6);
    expect(parseSize("1.5GB")).toBe(1.5e9);
    expect(parseSize(42)).toBe(42);
    expect(() => parseSize("lots")).toThrow();
  });

  test("路径模式转正则", () => {
    expect(globToRegExp("/a/*/c").test("/a/b/c")).toBe(true);
    expect(globToRegExp("/a/*/c").test("/a/b/x/c")).toBe(false);
    expect(globToRegExp("/a/**/c").test("/a/b/x/c")).toBe(true);
    expect(globToRegExp("/a/**").test("/a")).toBe(true);
    expect(globToRegExp("/a/**").test("/a/b/c")).toBe(true);
    expect(globToRegExp("/a/**").test("/ab")).toBe(false);
    expect(globToRegExp("/u/.*/**").test("/u/.cache/x")).toBe(true);
    expect(globToRegExp("/u/.*/**").test("/u/Projects/x")).toBe(false);
  });

  test("用户规则覆盖或关闭内置规则；danger/info 不能带清理动作", () => {
    const rules = parseRules(rulesYaml, `rules:\n  - { id: brew, disabled: true }\n  - { id: caches, name: 改名, category: cache, risk: danger, paths: [x], cleanup: trash }`);
    expect(rules.find((r) => r.id === "brew")).toBeUndefined();
    const caches = rules.find((r) => r.id === "caches")!;
    expect(caches.name).toBe("改名");
    expect(caches.cleanup).toBe("none");
  });

  test("无效规则报错", () => {
    expect(() => parseRules(`rules:\n  - { id: x, name: x, category: nope, risk: safe, paths: [a] }`)).toThrow();
    expect(() => parseRules(`rules:\n  - { id: x, name: x, category: dev, risk: safe }`)).toThrow();
  });
});

describe("evaluate", () => {
  const src = fakeSource(tree, [
    { dir: "/Users/me/Downloads", name: "old.dmg", size: 5 * MB, ageDays: 60 },
    { dir: "/Users/me/Downloads", name: "new.dmg", size: 5 * MB, ageDays: 2 },
    { dir: "/Users/me/Downloads", name: "old.pdf", size: 5 * MB, ageDays: 60 },
  ]);
  const ev = evaluate(src, parseRules(rulesYaml), ctx);
  const paths = (id: string) => ev.matches.filter((m) => m.ruleId === id).map((m) => m.path).sort();

  test("先匹配的规则优先，同一路径不重复", () => {
    expect(paths("brew")).toEqual(["/Users/me/Library/Caches/Homebrew"]);
    expect(paths("caches")).toEqual(["/Users/me/Library/Caches/com.foo"]); // tiny 小于 10MB
  });

  test("通配符匹配名字的一部分", () => {
    expect(paths("backup")).toEqual(["/Users/me/Library/Application Support/Docker-upgrade-backup-01"]);
  });

  test("危险规则也列出，但不能清理", () => {
    expect(paths("ai")).toEqual(["/Users/me/.claude", "/Users/me/Library/Application Support/Claude"]);
  });

  test("** 匹配任意深度，不重复匹配嵌套的同名目录，按修改时间过滤", () => {
    expect(paths("nm")).toEqual(["/Users/me/Projects/old/node_modules"]);
  });

  test("文件规则按扩展名和时间过滤", () => {
    expect(paths("installers")).toEqual(["/Users/me/Downloads/old.dmg"]);
  });

  test("命令规则带上展开后的命令", () => {
    expect(ev.matches.find((m) => m.ruleId === "brew")!.command).toBe("brew cleanup");
  });

  test("resolve：查到 ID 的项才有命令，{id} 和 {parent} 展开，显示名用查到的", () => {
    const rules = parseRules(`
rules:
  - id: caches
    name: 缓存
    category: cache
    risk: safe
    paths: [~/Library/Caches/*]
    cleanup: command
    resolve: thing
    frees: some
    command: tool rm {id} --in {parent}
`);
    const lookup = (kind: string, path: string) => (kind === "thing" && path.endsWith("/Homebrew") ? { id: "hb", label: "Homebrew 缓存" } : null);
    const res = evaluate(src, rules, { ...ctx, lookup });
    const byName = Object.fromEntries(res.matches.map((m) => [m.name, m]));
    expect(byName.Homebrew!.command).toBe("tool rm hb --in '/Users/me/Library/Caches'");
    expect(byName.Homebrew!.label).toBe("Homebrew 缓存");
    expect(byName["com.foo"]!.command).toBeUndefined();
    expect(rules[0]!.frees).toBe("some");
    expect(parseRules(rulesYaml).find((r) => r.id === "brew")!.frees).toBe("all");
  });

  test("分类按最内层归属，未覆盖的计入其他", () => {
    const cat = Object.fromEntries(ev.categories.map((c) => [c.id, c]));
    // docs：~/Downloads 20MB（info 规则）
    expect(cat.docs!.size).toBe(20 * MB);
    // cache：Homebrew 50 + com.foo 60 + tiny 1（分类不受 minSize 影响）
    expect(cat.cache!.size).toBe(111 * MB);
    // dev：.claude 80 + Claude 50 + 两个 node_modules 190×2
    expect(cat.dev!.size).toBe(510 * MB);
    const total = ev.categories.reduce((s, c) => s + c.size, 0);
    expect(total).toBe(900 * MB);
    expect(cat.cache!.cleanable).toBe(110 * MB);
  });

  test("扫描后已经不存在的路径不列出；不属于当前用户的标为不可移走", () => {
    const ev2 = evaluate(src, parseRules(rulesYaml), {
      ...ctx,
      stat: (p: string) => (p.endsWith("com.foo") ? null : { uid: p.includes("Docker") ? 0 : 501 }),
    });
    expect(ev2.matches.some((m) => m.path.endsWith("com.foo"))).toBe(false);
    expect(ev2.matches.find((m) => m.ruleId === "backup")!.owned).toBe(false);
  });
});

describe("内置规则", () => {
  const builtIn = parseRules(defaultRulesText);
  const old = 60;
  const src = fakeSource({
    Users: [2000 * MB, 0, {
      me: [2000 * MB, 0, {
        Code: [1500 * MB, 0, {
          rs: [300 * MB, old, { target: [300 * MB, old] }],
          notes: [200 * MB, old, { target: [200 * MB, old] }],
          py: [300 * MB, old, { ".venv": [300 * MB, old] }],
          site: [200 * MB, old, { venv: [200 * MB, old] }],
        }],
        Library: [500 * MB, 0, {
          "Application Support": [500 * MB, 0, {
            Claude: [200 * MB, 0, { Cache: [200 * MB, 0] }],
            Code: [300 * MB, 0, { CachedData: [300 * MB, 0] }],
          }],
          Developer: [1500 * MB, 0, {
            CoreSimulator: [1500 * MB, 0, {
              // 系统会动设备里的 data/tmp，整个目录的修改时间都很新；看 device.plist 才知道多久没用
              Devices: [1500 * MB, 0, {
                "AAAA-OLD": [900 * MB, 2],
                "BBBB-NEW": [500 * MB, 2],
                "CCCC-EMPTY": [100 * MB, old],
              }],
            }],
          }],
          pnpm: [900 * MB, 0, { store: [900 * MB, 0, { v10: [500 * MB, 0], v11: [100 * MB, 0], v3: [300 * MB, old] }] }],
        }],
        ".pnpm-store": [200 * MB, old, { v3: [200 * MB, old] }],
      }],
    }],
  });
  // 只有 rs 旁边有 Cargo.toml，只有 py/.venv 里有 pyvenv.cfg
  const present = new Set(["/Users/me/Code/rs/Cargo.toml", "/Users/me/Code/py/.venv/pyvenv.cfg"]);
  const ev = evaluate(src, builtIn, {
    ...ctx,
    lookup: (kind: string, path: string) => (kind === "pnpmStore" ? systemLookup(kind, path) : null),
    stat: (p: string) => {
      if (/Cargo\.toml$|pyvenv\.cfg$/.test(p) && !present.has(p)) return null;
      if (p.endsWith("/device.plist")) return { uid: 501, mtimeMs: NOW - (p.includes("OLD") ? old : 2) * DAY };
      return { uid: 501 };
    },
    readText: (p: string) =>
      p.endsWith("AAAA-OLD/device.plist") ? "<dict>\n\t<key>UDID</key>\n\t<string>AAAA-OLD</string>\n\t<key>name</key>\n\t<string>iPhone SE &amp; Co</string>\n</dict>" : null,
  });
  const paths = (id: string) => ev.matches.filter((m) => m.ruleId === id).map((m) => m.path);

  test("requires：旁边有 Cargo.toml 才算 Rust 编译产物，里面有 pyvenv.cfg 才算虚拟环境", () => {
    expect(paths("rust-target")).toEqual(["/Users/me/Code/rs/target"]);
    expect(paths("python-venvs")).toEqual(["/Users/me/Code/py/.venv"]);
  });

  test("网页缓存不碰危险规则覆盖的目录", () => {
    expect(paths("web-caches")).toEqual(["/Users/me/Library/Application Support/Code/CachedData"]);
    expect(paths("ai-tools")).toEqual(["/Users/me/Library/Application Support/Claude"]);
  });

  test("模拟器按设备列出：按 device.plist 判断 30 天没用，200MB 以上，命令带上 UDID", () => {
    const sims = ev.matches.filter((m) => m.ruleId === "sim-devices");
    expect(sims.map((m) => m.name)).toEqual(["AAAA-OLD"]);
    expect(sims[0]!.command).toBe("xcrun simctl delete AAAA-OLD");
    expect(sims[0]!.mtime).toBe(NOW - old * DAY);
    expect(sims[0]!.label).toBe("iPhone SE & Co");
  });

  test("内置命令都能直接运行：没有要手填的 <占位>，会提问的命令带上不提问的参数", () => {
    for (const r of builtIn.filter((x) => x.cleanup === "command")) {
      expect(r.command, r.id).toBeDefined();
      expect(r.command!, r.id).not.toMatch(/<[^>]+>/);
      if (r.resolve) expect(r.command!, r.id).toContain("{id}");
      if (/docker system prune/.test(r.command!)) expect(r.command!).toContain("-f");
      if (/conda clean/.test(r.command!)) expect(r.command!).toContain("-y");
      if (/pub cache clean/.test(r.command!)) expect(r.command!).toContain("--force");
    }
  });

  test("plist 取字符串键", () => {
    expect(plistString("<key>name</key> <string>a&lt;b</string>", "name")).toBe("a<b");
    expect(plistString("<key>name</key><integer>1</integer>", "name")).toBeUndefined();
    expect(plistString(null, "name")).toBeUndefined();
  });

  test("pnpm 新版存储用 prune，旧版 v3 存储单独列出、可移到废纸篓", () => {
    expect(paths("pnpm-store")).toEqual(["/Users/me/Library/pnpm/store/v10", "/Users/me/Library/pnpm/store/v11"]);
    expect(paths("pnpm-store-old").sort()).toEqual(["/Users/me/.pnpm-store/v3", "/Users/me/Library/pnpm/store/v3"]);
    expect(builtIn.find((r) => r.id === "pnpm-store-old")!.cleanup).toBe("trash");
    // 每个版本目录用对应版本的 pnpm 清，指定存储位置；只删一部分，不算进「能腾出」
    expect(ev.matches.filter((m) => m.ruleId === "pnpm-store").map((m) => m.command)).toEqual([
      "npx -y pnpm@10 store prune --store-dir '/Users/me/Library/pnpm/store'",
      "npx -y pnpm@11 store prune --store-dir '/Users/me/Library/pnpm/store'",
    ]);
    expect(builtIn.find((r) => r.id === "pnpm-store")!.frees).toBe("some");
    expect([isNvmDefault("v22.22.3", "22\n"), isNvmDefault("v22.22.3", "v22.22.3"), isNvmDefault("v20.1.0", "22"), isNvmDefault("v22.1.0", null)]).toEqual([true, true, false, false]);
    expect([pnpmMajor("/a/v3"), pnpmMajor("/a/v10"), pnpmMajor("/a/v2"), pnpmMajor("/a/files")]).toEqual(["9", "10", null, null]);
    expect(builtIn.find((r) => r.id === "bun-cache")!.cleanup).toBe("trash");
  });
});

describe("git worktree 和超大日志", () => {
  const builtIn = parseRules(defaultRulesText);
  const src = fakeSource(
    {
      Users: [3000 * MB, 0, {
        me: [3000 * MB, 0, {
          Code: [1400 * MB, 0, {
            app: [1100 * MB, 0, {
              ".git": [10 * MB, 0, {
                worktrees: [1 * MB, 0, { "fix-a": [0, 0], busy: [0, 0], "locked-one": [0, 0], gone: [0, 0] }],
              }],
            }],
            "bare.git": [10 * MB, 0, { worktrees: [1 * MB, 0, { x: [0, 0] }] }],
          }],
          // AI 工具自己的 worktrees 目录：不是 git 的登记目录，里面没有 gitdir
          ".codex": [1200 * MB, 0, {
            worktrees: [1200 * MB, 0, {
              "fix-a": [400 * MB, 40, { node_modules: [350 * MB, 40] }],
              busy: [400 * MB, 2],
              "locked-one": [400 * MB, 40],
            }],
          }],
          "wt-bare": [300 * MB, 40],
        }],
      }],
    },
    [
      { dir: "/Users/me/Code/app", name: "mysql.err", size: 3000 * MB, ageDays: 0 },
      { dir: "/Users/me/Code/app", name: "dev.log", size: 500 * MB, ageDays: 0 },
      { dir: "/Users/me/Code/app", name: "dump.txt", size: 2000 * MB, ageDays: 0 },
    ],
  );
  const text: Record<string, string> = {
    "/Users/me/Code/app/.git/worktrees/fix-a/gitdir": "/Users/me/.codex/worktrees/fix-a/.git\n",
    "/Users/me/Code/app/.git/worktrees/busy/gitdir": "/Users/me/.codex/worktrees/busy/.git\n",
    "/Users/me/Code/app/.git/worktrees/locked-one/gitdir": "/Users/me/.codex/worktrees/locked-one/.git\n",
    "/Users/me/Code/app/.git/worktrees/locked-one/locked": "",
    "/Users/me/Code/app/.git/worktrees/gone/gitdir": "/Users/me/.codex/worktrees/gone/.git\n",
    "/Users/me/Code/bare.git/worktrees/x/gitdir": "/Users/me/wt-bare/.git\n",
  };
  const ev = evaluate(src, builtIn, { ...ctx, readText: (p: string) => text[p] ?? null });
  const of = (id: string) => ev.matches.filter((m) => m.ruleId === id);

  test("从主仓库的登记找到闲置的 worktree，跳过最近改过的、加锁的和已经不在的", () => {
    expect(of("git-worktrees").map((m) => m.path)).toEqual(["/Users/me/.codex/worktrees/fix-a", "/Users/me/wt-bare"]);
    // 整个 worktree 已经列出，里面的 node_modules 不再单独列
    expect(ev.matches.some((m) => m.path.startsWith("/Users/me/.codex/worktrees/fix-a/"))).toBe(false);
  });

  test("命令里带上主仓库，裸仓库也能用", () => {
    expect(of("git-worktrees").map((m) => m.command)).toEqual([
      "git -C '/Users/me/Code/app' worktree remove '/Users/me/.codex/worktrees/fix-a'",
      "git -C '/Users/me/Code/bare.git' worktree remove '/Users/me/wt-bare'",
    ]);
  });

  test("超大日志：1GB 以上的 .log / .err / .out，不管多新", () => {
    expect(of("big-logs").map((m) => m.path)).toEqual(["/Users/me/Code/app/mysql.err"]);
  });
});

describe("checkTrashTarget", () => {
  const rules = parseRules(rulesYaml);
  const tctx = { home: HOME, uid: 501, dataDir: `${HOME}/Library/Application Support/diskboard`, rules };
  const mine = (() => ({ uid: 501 })) as any;
  const roots = (() => ({ uid: 0 })) as any;
  const missing = (() => {
    throw new Error("ENOENT");
  }) as any;

  test("允许移走普通的用户目录", () => {
    expect(checkTrashTarget(`${HOME}/Library/Caches/com.foo`, tctx, mine, () => true)).toBeNull();
  });

  test("拒绝受保护目录、相对路径和不规范路径", () => {
    expect(checkTrashTarget(HOME, tctx, mine)).toBe("protected");
    expect(checkTrashTarget(`${HOME}/Library`, tctx, mine)).toBe("protected");
    expect(checkTrashTarget("/", tctx, mine)).toBe("protected");
    expect(checkTrashTarget("Library/Caches", tctx, mine)).toBe("relative");
    expect(checkTrashTarget(`${HOME}/Library/Caches/../..`, tctx, mine)).toBe("unnormalized");
    expect(checkTrashTarget(`${HOME}/x/`, tctx, mine)).toBe("unnormalized");
  });

  test("拒绝危险规则覆盖的路径及其子路径", () => {
    expect(checkTrashTarget(`${HOME}/.claude`, tctx, mine)).toBe("danger");
    expect(checkTrashTarget(`${HOME}/.claude/projects`, tctx, mine)).toBe("danger");
  });

  test("拒绝 diskboard 数据目录及其祖先", () => {
    expect(checkTrashTarget(tctx.dataDir, tctx, mine)).toBe("own-data");
    expect(checkTrashTarget(`${tctx.dataDir}/meta.db`, tctx, mine)).toBe("own-data");
    expect(checkTrashTarget(`${HOME}/Library/Application Support`, tctx, mine)).toBe("own-data");
  });

  test("拒绝不属于当前用户或不存在的路径", () => {
    expect(checkTrashTarget("/Library/Caches/x", tctx, roots)).toBe("not-owned");
    expect(checkTrashTarget(`${HOME}/gone`, tctx, missing)).toBe("missing");
  });

  test("自己或上级目录只读时拒绝，并给出 chmod 命令", () => {
    const zip = `${HOME}/Projects/app/__MACOSX/app/node_modules`;
    const parentRo = (p: string) => p !== `${HOME}/Projects/app/__MACOSX/app`;
    const selfRo = (p: string) => p !== zip;
    expect(checkTrashTarget(zip, tctx, mine, parentRo)).toBe("read-only");
    expect(checkTrashTarget(zip, tctx, mine, selfRo)).toBe("read-only");
    expect(readOnlyParts(zip, true, parentRo)).toEqual([`${HOME}/Projects/app/__MACOSX/app`]);
    // 文件只看上级目录
    expect(readOnlyParts(`${HOME}/a.log`, false, (p) => p === `${HOME}/a.log` ? false : true)).toEqual([]);
    expect(readOnlyFix([`${HOME}/it's`, zip])).toBe(`chmod u+w '${HOME}/it'\\''s' '${zip}'`);
  });
});
