/**
 * 测试管理页面的前端请求封装。
 *
 * 统一处理 JSON 解析、非 2xx 错误（含 401/403 语义）与网络失败，
 * 让各 Tab 组件能以一致方式呈现空态 / 错误态 / mutation 反馈。
 */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function extractError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {error?: unknown};
    if (data && typeof data.error === "string") return data.error;
  } catch {
    /* 忽略非 JSON 响应 */
  }
  if (res.status === 401) return "登录状态已失效，请重新登录";
  if (res.status === 403) return "无权访问该项目数据";
  return `请求失败（${res.status}）`;
}

/** 把网络异常归一为可读中文错误。 */
function toNetworkError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  return new ApiError(0, "网络请求失败，请检查连接后重试");
}

export async function apiGet<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {headers: {Accept: "application/json"}});
  } catch (err) {
    throw toNetworkError(err);
  }
  if (!res.ok) throw new ApiError(res.status, await extractError(res));
  return (await res.json()) as T;
}

async function mutate<T>(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {"Content-Type": "application/json"},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw toNetworkError(err);
  }
  if (!res.ok) throw new ApiError(res.status, await extractError(res));
  return (await res.json()) as T;
}

export function apiPost<T>(url: string, body?: unknown): Promise<T> {
  return mutate<T>(url, "POST", body);
}

export function apiPatch<T>(url: string, body?: unknown): Promise<T> {
  return mutate<T>(url, "PATCH", body);
}

export function apiDelete<T>(url: string): Promise<T> {
  return mutate<T>(url, "DELETE");
}

/** 从任意抛出的异常提取可展示的中文信息。 */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "操作失败，请重试";
}
