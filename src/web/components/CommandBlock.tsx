import { useState } from "react";
import { api, ApiError } from "../api";
import { lang, t } from "../i18n";

/** 一行命令，加「在终端中运行」和复制按钮 */
export function CommandBlock({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);

  const run = async () => {
    try {
      await api.runInTerminal(command, lang);
      setNote({ text: t.clean.terminalOpened, error: false });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      setNote({ text: t.errors[code as keyof typeof t.errors] ?? String(e), error: true });
      setTimeout(() => setNote(null), 4000);
    }
  };

  return (
    <div className="command-wrap">
      <div className="command">
        <code>{command}</code>
        <button className="ghost small" onClick={run}>
          {t.clean.runInTerminal}
        </button>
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
      {note && <p className={`command-note${note.error ? " error" : ""}`}>{note.text}</p>}
    </div>
  );
}
