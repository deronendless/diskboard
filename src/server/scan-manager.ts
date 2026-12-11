/** 管理后台扫描：同一时间只跑一个，扫完才切换为最新快照 */
import { newProgress, scan, type ScanProgress } from "./scanner";
import type { Store } from "./store";
import { defaultScanRoot, volumeInfo } from "./volume";

export interface RunningScan {
  snapshotId: number;
  progress: ScanProgress;
  scanRoot: string;
}

export class ScanManager {
  private current: { info: RunningScan; abort: AbortController } | null = null;

  constructor(
    private store: Store,
    private root = defaultScanRoot(),
    /** 每次扫描成功后调用（用于把已消失的标记记为已清理） */
    private onDone: () => void = () => {},
  ) {}

  get running(): RunningScan | null {
    return this.current?.info ?? null;
  }

  start(): RunningScan {
    if (this.current) throw new Error("已有扫描在进行");
    const { scanRoot, displayRoot } = this.root;
    const vol = volumeInfo(scanRoot);
    const snapshotId = this.store.createSnapshot({
      scanRoot,
      displayRoot,
      volumeTotal: vol.total,
      volumeUsed: vol.used,
      volumeFree: vol.free,
      localSnapshots: vol.localSnapshots,
    });
    const abort = new AbortController();
    const info: RunningScan = { snapshotId, progress: newProgress(), scanRoot };
    this.current = { info, abort };
    void this.run(info, abort.signal);
    return info;
  }

  cancel() {
    this.current?.abort.abort();
  }

  private async run(info: RunningScan, signal: AbortSignal) {
    const writer = this.store.openWriter(info.snapshotId);
    try {
      const res = await scan({ root: info.scanRoot, sink: writer, signal, progress: info.progress });
      if (res.cancelled) {
        writer.abort();
        this.store.finishSnapshot(info.snapshotId, "cancelled", {});
      } else {
        info.progress.currentPath = "正在建立索引…";
        writer.finish();
        this.store.finishSnapshot(info.snapshotId, "done", res);
        this.onDone();
      }
    } catch (e) {
      writer.abort();
      this.store.finishSnapshot(info.snapshotId, "failed", { error: String(e) });
      console.error("扫描失败", e);
    } finally {
      this.current = null;
    }
  }
}
