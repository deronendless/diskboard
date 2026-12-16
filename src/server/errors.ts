/**
 * 后端返回给界面的错误和拒绝原因都用代码，界面按当前语言显示文字（见 src/web/i18n.ts）。
 */

/** /api 请求失败时返回 { error: ErrorCode } */
export type ErrorCode = "host" | "token" | "demo" | "not-found" | "scan-running" | "scan-in-progress" | "bad-request" | "terminal";

/** 不能移到废纸篓的原因 */
export type TrashRefusal = "relative" | "protected" | "unnormalized" | "own-data" | "danger" | "missing" | "not-owned" | "read-only" | "trash-failed";
