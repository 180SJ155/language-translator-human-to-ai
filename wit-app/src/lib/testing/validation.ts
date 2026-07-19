import {NextResponse} from "next/server";

// ── HTTP 响应助手 ──────────────────────────────────────
export function jsonError(
  status: number,
  error: string,
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json({error, ...(extra ?? {})}, {status});
}

export const unauthorized = (): NextResponse => jsonError(401, "Unauthorized");
export const forbidden = (message = "Forbidden"): NextResponse =>
  jsonError(403, message);
export const notFound = (message = "not found"): NextResponse =>
  jsonError(404, message);
export const badRequest = (message: string): NextResponse =>
  jsonError(400, message);
export const conflict = (message: string): NextResponse =>
  jsonError(409, message);

// ── 基础校验 ───────────────────────────────────────────
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** 解析枚举值：命中白名单返回该值，否则 undefined。 */
export function parseEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

/** 非空字符串（去除首尾空白后仍有内容）。 */
export function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** 可空文本字段：null / "" 归一为 null，非字符串返回 undefined（表示无效）。 */
export function optionalText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Postgres 唯一约束冲突（用于业务编号生成重试）。 */
export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as {code?: string}).code === "23505"
  );
}

/** 安全解析请求体，非法 JSON 或非对象返回 null。 */
export async function readBody(
  request: Request,
): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
