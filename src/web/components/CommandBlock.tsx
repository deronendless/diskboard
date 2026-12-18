import { useState } from "react";
import { api, ApiError, type RunResult } from "../api";
import { bytes } from "../format";
import { t } from "../i18n";

interface Props {
  command: string;
  /** 这条命令只删一部分（prune 之类），确认时要说清楚 */
  partial?: boolean;
  /** 运行完交给上层显示结果并刷新数据（清理完这一项会从列表里消失，结果要显示在别处）；不给就显示在这里 */
  onResult?: (result: RunResult) => void | Promise<void>;
}

/** 一行命令：「运行」先确认，再由 diskboard 运行，运行完显示实际腾出多少；也可以复制 */
export function CommandBlock({ command, partial, onResult }: Props) {
  const [copied, setCopied] = useState(false);
  const [state, setState] = useState<"idle" | "confirm" | "running">("idle");
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setState("running");
    setResult(null);
    setError(null);
    try {
      const res = await api.run(command);
      if (onResult) await onResult(res);
      else setResult(res);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      setError(t.errors[code as keyof typeof t.errors] ?? String(e));
    } finally {
      setState("idle");
    }
  };

  return (
    <div className="command-wrap">
      <div className="command">
        <code>{command}</code>
        {state === "idle" && (
          <button className="ghost small" onClick={() => setState("confirm")}>
            {t.clean.run}
          </button>
        )}
        <button
          className="ghost small"
          onClick={async () => {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? t.clean.copied : t.clean.copy}
        </button>
      </div>
      {state === "confirm" && (
        <div className="command-confirm">
          <p>{partial ? t.clean.runConfirmSome : t.clean.runConfirm}</p>
          <div className="command-confirm-actions">
            <button className="ghost small" onClick={() => setState("idle")}>
              {t.clean.cancel}
            </button>
            <button className="primary small" onClick={run}>
              {t.clean.runConfirmBtn}
            </button>
          </div>
        </div>
      )}
      {state === "running" && <p className="command-note">{t.clean.running}</p>}
      {error && <p className="command-note error">{error}</p>}
      {result && <RunSummary result={result} />}
    </div>
  );
}

/** 命令运行结果：实际腾出多少，失败或没腾出时说清楚，输出折叠起来 */
export function RunSummary({ result }: { result: RunResult }) {
  const measured = result.items.length > 0 || result.freed > 0;
  const summary = result.timedOut
    ? t.clean.runTimeout
    : !result.ok
      ? result.freed > 0
        ? t.clean.runFailedPartly(result.exitCode, bytes(result.freed))
        : t.clean.runFailed(result.exitCode)
      : result.freed > 0
        ? t.clean.runFreed(bytes(result.freed))
        : measured
          ? t.clean.runNothing
          : t.clean.runDone;
  const tone = !result.ok ? " error" : result.freed > 0 || !measured ? " good" : " warn";
  return (
    <div className={`command-note${tone}`}>
      <span>{summary}</span>
      {result.output && (
        <details className="raw-error">
          <summary>{t.clean.output}</summary>
          <pre>{result.output}</pre>
        </details>
      )}
    </div>
  );
}
