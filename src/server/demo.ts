/**
 * 演示模式（DISKBOARD_DEMO=1）：用虚构的「/Users/demo」磁盘生成两次快照，
 * 不扫描、不读真实文件，用于截图和试用界面。
 */
import { systemLookup } from "./lookups";
import type { Store } from "./store";

const pnpmLookup = (path: string) => systemLookup("pnpmStore", path);

export const DEMO_HOME = "/Users/demo";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const DAY = 86_400_000;

/** 目录树：数字是这个目录自身（不含子目录）的大小，单位 GB */
type Spec = { [name: string]: number | Spec };
/** 文件：所在目录路径 → [文件名, GB, 距今天数] */
type FileSpec = Record<string, [string, number, number][]>;
/** 子树最后修改时间（距今天数），没写的按 1 天 */
type AgeSpec = Record<string, number>;

function tree(v: 0 | 1): Spec {
  // v = 0 是一周前的快照，v = 1 是最新快照
  const pick = (old: number, now: number) => (v === 0 ? old : now);
  return {
    Users: {
      demo: {
        Library: {
          Developer: {
            CoreSimulator: {
              Devices: {
                "4F1C2A9E-7B3D-4E8A-9C61-2D5B8F0A3E17": pick(7.4, 9.1),
                "9A2E6C41-0D7F-4B3A-8E52-C6F1A7D9B204": 5.2,
                "C37B5D90-2E4A-4F18-A6C3-81E9F02D4B6A": 4.1,
                "E8D04F2B-6A19-4C7E-B3D5-7F2A9C1E0B58": pick(1.9, 3.9),
              },
              Caches: 4.2,
            },
            Xcode: {
              DerivedData: pick(9.8, 21.4),
              "iOS DeviceSupport": { "17.5 (21F79)": 6.1, "18.2 (22C152)": 7.4 },
              Archives: { "2025-03-02": 1.2, "2025-08-19": 0.9 },
            },
          },
          Caches: {
            Homebrew: 6.8,
            JetBrains: 5.6,
            "com.spotify.client": 3.1,
            Google: 2.4,
            Yarn: 2.2,
            "com.apple.Safari": 0.9,
          },
          "Application Support": {
            Code: 4.5,
            Slack: 2.8,
            Claude: 1.6,
            "Docker-upgrade-backup-01": 3.9,
            "Google Chrome": 3.3,
            MobileSync: { Backup: { "iPhone 12": 11.8 } },
          },
          Containers: {
            "com.docker.docker": 0.3,
            "com.apple.mail": 2.6,
            "com.tencent.xinWeChat": { Data: { Documents: { xwechat_files: 9.7 }, Library: { Caches: 1.3 } } },
          },
          "Group Containers": 6.2,
          Logs: { JetBrains: 1.1, DiagnosticReports: 0.4 },
          Mail: 3.2,
        },
        ".npm": { _cacache: 7.6 },
        ".gradle": { caches: 9.3, wrapper: { dists: 2.1 } },
        ".cache": { huggingface: pick(8.1, 12.5), pip: 1.8 },
        ".ollama": { models: pick(11.2, 19.4) },
        ".nvm": { versions: { node: { "v16.20.2": 0.25, "v18.20.4": 0.28, "v22.11.0": 0.31 } } },
        ".android": { avd: { "Pixel_8_API_35.avd": 14.2 } },
        ".bun": { install: { cache: 3.4 } },
        ".pnpm-store": { v3: 1.2 },
        ".claude": 0.8,
        ".codex": {
          sessions: 0.4,
          worktrees: {
            "web-app-fix-login": { node_modules: 1.4, src: 0.3 },
            "web-app-add-search": { node_modules: 1.3, src: 0.3 },
          },
        },
        Projects: {
          "web-app": { node_modules: 1.4, src: 0.3, ".git": { objects: 0.2, worktrees: { "fix-login": 0, "add-search": 0 } } },
          "old-site": { node_modules: 0.7, src: 0.1 },
          api: { node_modules: 0.9, src: 0.2 },
          mobile: 6.1,
          "rust-cli": { target: 4.7, src: 0.05 },
          "ml-notes": { ".venv": 2.4, notebooks: 0.3 },
        },
        Documents: 18.4,
        Desktop: 2.1,
        Downloads: pick(1.3, 0.4),
        Movies: 3.5,
        Music: 8.2,
        Pictures: { "Photos Library.photoslibrary": 38.6 },
        ".Trash": pick(0.8, 3.6),
      },
      Shared: 1.2,
    },
    Applications: {
      "Xcode.app": 12.1,
      "Android Studio.app": 3.4,
      "Docker.app": 2.1,
      "Google Chrome.app": 1.4,
      "Visual Studio Code.app": 0.7,
      "Slack.app": 0.5,
      "Figma.app": 0.4,
    },
    Library: {
      Developer: {
        CoreSimulator: {
          Cryptex: { Images: { bundle: { "SimRuntimeBundle-iOS-18.2": 8.2, "SimRuntimeBundle-iOS-17.5": 7.6 } } },
        },
      },
      "Application Support": 2.3,
      Fonts: 0.6,
    },
    private: { var: { vm: 4.0, folders: 3.1, log: 0.6, db: 1.2 } },
    opt: { homebrew: 5.5 },
  };
}

const FILES: FileSpec = {
  "/Users/demo/Downloads": [
    ["Xcode_16.1.xip", 0, 75],
    ["Docker.dmg", 0.6, 52],
    ["Figma-1.2.dmg", 0.3, 40],
    ["report.pdf", 0.01, 3],
  ],
  "/Users/demo/Movies": [["wedding-4k.mov", 14.2, 400], ["screen-recording.mov", 1.6, 12]],
  "/Users/demo/Library/Containers/com.docker.docker": [["Docker.raw", 0, 1]],
  "/Users/demo/.android/avd/Pixel_8_API_35.avd": [["userdata-qemu.img", 6.4, 20]],
  "/Users/demo/Projects/rust-cli": [["Cargo.toml", 0, 75]],
  "/Users/demo/Projects/api": [["server.log", 4.2, 0]],
  "/Users/demo/Documents": [["design-assets.zip", 3.1, 260], ["taxes-2024.pdf", 0.02, 200]],
  "/private/var/vm": [["sleepimage", 2.0, 1], ["swapfile0", 2.0, 1]],
};

const AGES: AgeSpec = {
  "/Users/demo/Projects/old-site": 220,
  "/Users/demo/Projects/api/node_modules": 45,
  "/Users/demo/Projects/web-app/node_modules": 3,
  "/Users/demo/Library/Developer/Xcode/Archives": 120,
  "/Users/demo/Projects/rust-cli": 75,
  "/Users/demo/.codex/worktrees": 24,
  "/Users/demo/Projects/ml-notes": 50,
  "/Users/demo/Library/Application Support/MobileSync/Backup": 300,
  "/Users/demo/Library/Developer/CoreSimulator/Devices/9A2E6C41-0D7F-4B3A-8E52-C6F1A7D9B204": 45,
  "/Users/demo/Library/Developer/CoreSimulator/Devices/C37B5D90-2E4A-4F18-A6C3-81E9F02D4B6A": 72,
  "/Users/demo/.pnpm-store": 400,
};

/** 演示用的 worktree 登记：主仓库 .git/worktrees/<名字>/gitdir 的内容 */
const GITDIRS: Record<string, string> = {
  "/Users/demo/Projects/web-app/.git/worktrees/fix-login/gitdir": "/Users/demo/.codex/worktrees/web-app-fix-login/.git\n",
  "/Users/demo/Projects/web-app/.git/worktrees/add-search/gitdir": "/Users/demo/.codex/worktrees/web-app-add-search/.git\n",
};
/** 演示用的模拟器设备名：Devices/<UDID>/device.plist */
const SIM_NAMES: Record<string, string> = {
  "4F1C2A9E-7B3D-4E8A-9C61-2D5B8F0A3E17": "iPhone 17 Pro",
  "9A2E6C41-0D7F-4B3A-8E52-C6F1A7D9B204": "iPhone 15",
  "C37B5D90-2E4A-4F18-A6C3-81E9F02D4B6A": "iPad Air 11-inch (M2)",
  "E8D04F2B-6A19-4C7E-B3D5-7F2A9C1E0B58": "iPhone 16e",
};
const SIM_PLIST = /^\/Users\/demo\/Library\/Developer\/CoreSimulator\/Devices\/([^/]+)\/device\.plist$/;

/** 演示用的 resolve 查询：模拟器运行时按目录名给一个假 ID，pnpm 按版本目录 */
export const demoLookup = (kind: string, path: string): { id: string; label?: string } | null => {
  if (kind === "pnpmStore") return pnpmLookup(path);
  if (kind === "nvmVersion") return path.endsWith("/v22.11.0") ? null : { id: path.slice(path.lastIndexOf("/") + 1) };
  const v = kind === "simRuntime" ? path.match(/SimRuntimeBundle-iOS-([\d.]+)$/)?.[1] : undefined;
  return v ? { id: `DEMO-IOS-${v.replace(".", "-")}`, label: `iOS ${v}` } : null;
};

export const demoReadText = (path: string) => {
  const sim = SIM_NAMES[path.match(SIM_PLIST)?.[1] ?? ""];
  if (sim) return `<plist version="1.0"><dict><key>name</key><string>${sim}</string></dict></plist>`;
  return GITDIRS[path] ?? null;
};

/** 下载里的 Xcode 安装包只在旧快照里，新快照已经删了；Docker.raw 跟着 Docker 目录变 */
function filesFor(v: 0 | 1): FileSpec {
  return {
    ...FILES,
    "/Users/demo/Downloads": v === 0 ? [["Xcode_16.1.xip", 7.9, 68], ...FILES["/Users/demo/Downloads"]!.slice(1)] : FILES["/Users/demo/Downloads"]!.slice(1),
    "/Users/demo/Library/Containers/com.docker.docker": [["Docker.raw", v === 0 ? 26.5 : 32.4, 1]],
  };
}

function writeSnapshot(store: Store, v: 0 | 1, at: number) {
  const vol = { total: 494 * GB, used: v === 0 ? 431 * GB : 448 * GB };
  const id = store.createSnapshot({
    scanRoot: "/System/Volumes/Data",
    displayRoot: "/",
    volumeTotal: vol.total,
    volumeUsed: vol.used,
    volumeFree: vol.total - vol.used - 9 * GB,
    localSnapshots: 2,
  });
  const w = store.openWriter(id);
  const files = filesFor(v);
  let next = 1;
  let totalFiles = 0;
  let totalDirs = 0;

  /** 后序写入：先写子目录，再写自己；返回子树大小、文件数、目录数和最新修改时间 */
  const walk = (name: string, spec: number | Spec, parentId: number | null, path: string, inherited: number) => {
    const id = next++;
    const age = AGES[path] ?? inherited;
    let size = 0;
    let fileCount = 0;
    let dirCount = 0;
    let mtime = at - age * DAY;
    // 目录自身的文件：数字部分按每 256KB 一个文件估算
    const own = typeof spec === "number" ? spec * GB : 0.02 * GB;
    size += own;
    fileCount += Math.max(1, Math.round(own / (MB / 4)));
    for (const [fname, gb, days] of files[path] ?? []) {
      const s = Math.max(gb * GB, MB);
      size += s;
      fileCount++;
      w.file({ dirId: id, name: fname, size: s, apparent: s, mtime: at - days * DAY, atime: at - days * DAY });
    }
    if (typeof spec === "object") {
      for (const [child, sub] of Object.entries(spec)) {
        const r = walk(child, sub, id, path === "/" ? `/${child}` : `${path}/${child}`, age);
        size += r.size;
        fileCount += r.files;
        dirCount += r.dirs + 1;
        mtime = Math.max(mtime, r.mtime);
      }
    }
    w.dir({ id, parentId, name, size, apparent: size, files: fileCount, dirs: dirCount, mtime, denied: false, deniedCount: 0 });
    totalFiles = fileCount;
    totalDirs = dirCount;
    return { id, size, files: fileCount, dirs: dirCount, mtime };
  };

  const root = walk("/", tree(v), null, "/", 1);
  w.finish();
  store.finishSnapshot(id, "done", { rootId: root.id, size: root.size, apparent: root.size, files: totalFiles, dirs: totalDirs, denied: 0 });
  // 扫描时间改成演示用的时间点
  store.meta.query("UPDATE snapshots SET started_at = ?, finished_at = ? WHERE id = ?").run(at - 95_000, at, id);
}

/** 数据目录里还没有快照时，写入一周前和今天两次演示快照 */
export function seedDemo(store: Store) {
  if (store.listSnapshots().length > 0) return;
  const now = Date.now();
  writeSnapshot(store, 0, now - 7 * DAY - 20 * 60_000);
  writeSnapshot(store, 1, now - 20 * 60_000);
}
