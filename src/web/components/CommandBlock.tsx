import { useState } from "react";
import { t } from "../i18n";

/** 一行命令加复制按钮 */
export function CommandBlock({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="command">
      <code>{command}</code>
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
  );
}
