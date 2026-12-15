import { lang, t, type Strings } from "./i18n";

/** 按十进制单位格式化（与 Finder、系统设置一致：1 GB = 10^9 字节） */
export function bytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  const digits = v >= 100 || i === 0 ? 0 : v >= 10 ? 1 : 2;
  return `${v.toFixed(digits)} ${units[i]}`;
}

export function count(n: number): string {
  return n.toLocaleString(lang === "en" ? "en-US" : "zh-CN");
}

export function percent(part: number, whole: number): string {
  if (!whole) return "—";
  const p = (part / whole) * 100;
  if (p > 0 && p < 0.1) return "<0.1%";
  return `${p.toFixed(p >= 10 ? 0 : 1)}%`;
}

export function date(ms: number): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function dateTime(ms: number): string {
  const d = new Date(ms);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${date(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 时长：秒、分、小时、天，最多两级；tm 默认是当前语言的写法 */
export function duration(ms: number, tm: Strings["time"] = t.time): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return tm.s(s);
  const m = Math.floor(s / 60);
  if (m < 60) return tm.ms(m, s % 60);
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? tm.hm(h, m % 60) : tm.h(h);
  const d = Math.floor(h / 24);
  return h % 24 ? tm.dh(d, h % 24) : tm.d(d);
}

/** 带符号的大小：+1.20 GB / −300 MB */
export function signedBytes(n: number): string {
  if (n === 0) return "0 B";
  return `${n > 0 ? "+" : "−"}${bytes(Math.abs(n))}`;
}

/** 简短日期：12月11日 / Dec 11；跨年时带上年份 */
export function shortDate(ms: number, tm: Strings["time"] = t.time): string {
  const d = new Date(ms);
  const [y, m, day] = [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  return y === new Date().getFullYear() ? tm.md(m, day) : tm.ymd(y, m, day);
}
