import { useState, type ReactNode } from "react";

export interface TipState {
  x: number;
  y: number;
  content: ReactNode;
}

/** 跟随鼠标的提示框；位置用视口坐标，靠近右/下边缘时翻到另一侧 */
export function useTooltip() {
  const [tip, setTip] = useState<TipState | null>(null);
  const show = (e: React.MouseEvent, content: ReactNode) => setTip({ x: e.clientX, y: e.clientY, content });
  const hide = () => setTip(null);
  const node = tip ? (
    <div
      className="tooltip"
      role="tooltip"
      style={{
        left: tip.x + 14,
        top: tip.y + 14,
        transform: `translate(${tip.x > window.innerWidth - 280 ? "calc(-100% - 28px)" : "0"}, ${
          tip.y > window.innerHeight - 120 ? "calc(-100% - 28px)" : "0"
        })`,
      }}
    >
      {tip.content}
    </div>
  ) : null;
  return { show, hide, node };
}
