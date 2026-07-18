# 私有 GitLab 仓库支持 — 方案设计

> 状态：已确认，开发中 | 日期：2026-05-10

---

## 一、背景与目标

项目基因模块当前只能读取 GitHub **公开仓库**（通过 GitHub API 获取 Commit SHA + HTTPS 无认证克隆）。
目标：支持企业内网私有化部署的 GitLab 仓库，用户在前端输入账号凭证，完成认证克隆与分析。

---

## 二、核心安全约束

| 约束                    | 说明                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| 凭证不落磁盘            | username/password 只在本次请求内存中存在，不写入数据库、不写入日志                               |
| 凭证不出现在 URL        | 当前 `EventSource` 用 GET + query param，凭证会被服务器 access log 记录 → **必须改为 POST body** |
| 数据库只存净 URL        | `project_analyses.repo_url` 仍存不含凭证的原始 URL（`https://gitlab.company.com/group/repo`）    |
| git 认证 URL 仅内存构造 | 实际克隆 URL：`https://{user}:{pass}@gitlab.company.com/group/repo`，构造在内存，用后即弃        |

---

## 三、技术方案

### 3.1 前端交互（`page.tsx`）

#### URL 自动检测逻辑

```
输入框失焦或内容变化时：
  若 URL 包含 github.com  → 隐藏凭证面板（当前行为不变）
  否则                    → 展开凭证面板，提示"检测到非 GitHub 仓库，请输入访问凭证"
```

**凭证面板 UI 草图**：

```
┌─────────────────────────────────────────────────────────────┐
│  仓库地址  [https://git.company.com/group/repo        ] [分析] [↺]
│
│  ⚠ 检测到非 GitHub 仓库，请输入访问凭证（可选）
│  用户名   [______________________]
│  密码/Token [••••••••••••••••••••]  👁
│  [ ] 在本浏览器标签页中记住凭证（仅会话级 sessionStorage，关闭页面即清除）
└─────────────────────────────────────────────────────────────┘
```

> **待确认问题 1**：密码/Token 是否需要"记住"功能？建议用 `sessionStorage`（刷新即清除），不使用 `localStorage`。

#### 请求方式变更

|          | 当前（GitHub 公开）                       | 新增（GitLab 私有）                               |
| -------- | ----------------------------------------- | ------------------------------------------------- |
| 方式     | `GET /stream?repoUrl=...` + `EventSource` | `POST /stream` body JSON + `fetch` ReadableStream |
| 凭证位置 | —                                         | POST body `{ username, password }`                |
| 前端解析 | `EventSource.addEventListener`            | 逐行解析 `data: {...}\n\n`（与 chat 端点同模式）  |

> **方案选择说明**：EventSource 只支持 GET，无法传递 body，因此凭证分析必须改用 `fetch` 流式读取 SSE。同时为代码统一，**建议将 GitHub 公开仓库的流式接口也一并改为 POST**（repoUrl 放 body，username/password 为空），这样前端只维护一套逻辑。
>
> **待确认问题 2**：是否接受把 GitHub 公开仓库的请求也统一改为 POST？还是保留 GET + EventSource 作为兼容路径？

---

### 3.2 后端 API

#### 新增 POST 端点（或将现有 GET 改为 POST）

**路径**：`POST /api/projects/[id]/repo-analysis/stream`

**Request Body**：

```json
{
  "repoUrl": "https://git.company.com/group/repo",
  "username": "zhangsan", // 可选，为空时走无认证克隆（GitHub 公开仓库）
  "password": "glpat-xxxx", // 可选，Personal Access Token 或密码
  "force": false
}
```

**Response**：`Content-Type: text/event-stream`（格式与当前 GET 端点完全一致）

**输入校验**：

- `repoUrl` 必须以 `https://` 开头（拒绝 `git://`、`ssh://` 等不支持 HTTPS 基本认证的协议）
- `username` 和 `password` 如果一个非空则另一个也必须非空
- 长度限制：username ≤ 255，password ≤ 512

---

### 3.3 克隆层（`lib/repo/cloner.ts`）

#### `cloneOrUpdate` 签名变更

```typescript
export interface RepoCredentials {
  username: string;
  password: string;
}

export async function cloneOrUpdate(
  repoUrl: string,
  credentials?: RepoCredentials,
): Promise<{commitSha: string; repoDir: string}>;
```

#### 认证 URL 构造

```typescript
function buildAuthUrl(repoUrl: string, credentials?: RepoCredentials): string {
  if (!credentials) return repoUrl;
  const url = new URL(repoUrl);
  url.username = encodeURIComponent(credentials.username);
  url.password = encodeURIComponent(credentials.password);
  return url.toString(); // 仅在内存中使用，绝不打日志
}
```

#### 日志安全

```typescript
// ❌ 禁止
console.log("Cloning", authUrl);

// ✅ 正确
console.log("Cloning", repoUrl); // 使用原始净 URL 做日志
```

#### 本地缓存目录命名

目录名由 `repoDirName(repoUrl)` 生成（不含凭证），逻辑不变。同一仓库不同凭证共享缓存目录（企业场景下通常同一仓库只有一套凭证）。

---

### 3.4 缓存策略 — GitLab 与 GitHub 的差异

|                | GitHub 公开        | GitLab 私有                           |
| -------------- | ------------------ | ------------------------------------- |
| 预克隆获取 SHA | ✅ GitHub REST API | ❌ 需要凭证，且各企业 GitLab 版本不一 |
| 当前缓存命中   | 比对远端 SHA → DB  | —                                     |

**GitLab 缓存方案（推荐：克隆后比对）**：

```
1. 跳过预克隆 SHA 获取
2. 执行克隆（或 pull）→ 得到本地 commitSha
3. 查 DB：同 repoUrl + commitSha + status=done → 命中缓存，直接返回 report
4. 未命中 → 走完整分析流程
```

代价：每次分析都需要先 `git pull`（shallow，速度快），但避免了调用各企业 GitLab API 的兼容性问题。

> **待确认问题 3**：GitLab 仓库是否可以接受"每次都需要 git pull 才能判断缓存是否有效"的方案？还是希望像 GitHub 一样完全跳过克隆步骤来命中缓存？（若需要，可实现 GitLab API 调用，但需处理各版本兼容性。）

---

### 3.5 数据库变更

**不需要新增表或列**。

- `project_analyses.repo_url` 存储净 URL（不含凭证）→ 维持现状
- 凭证**不持久化**，每次分析时由用户重新提供

---

## 四、改动范围一览

| 文件                                                      | 改动类型 | 说明                                                           |
| --------------------------------------------------------- | -------- | -------------------------------------------------------------- |
| `src/app/projects/[id]/page.tsx`                          | 修改     | 凭证 UI、URL 类型检测、EventSource → fetch stream              |
| `src/app/api/projects/[id]/repo-analysis/stream/route.ts` | 修改     | GET → POST，接收并传递凭证（不落库）                           |
| `src/lib/repo/cloner.ts`                                  | 修改     | `cloneOrUpdate` 支持 `credentials` 参数，GitLab 克隆后缓存逻辑 |
| `src/app/api/projects/[id]/repo-analysis/route.ts`        | 可能修改 | GET（查已有分析）不受影响                                      |

无需数据库 migration。

---

## 五、待确认问题汇总

| #      | 问题                    | 选项                                                                                                             |
| ------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Q1** | 凭证"记住"需求          | A. 不记住（每次手填）/ B. sessionStorage（关闭 Tab 清除，**推荐**）/ C. localStorage（持久，不推荐）             |
| **Q2** | GitHub 公开仓库请求方式 | A. 统一改为 POST（代码简洁，**推荐**）/ B. 保留 GET+EventSource，仅 GitLab 走 POST                               |
| **Q3** | GitLab 缓存策略         | A. 克隆后比对 SHA（实现简单，**推荐**）/ B. 调用 GitLab API 预取 SHA（需处理版本兼容）                           |
| **Q4** | 支持的凭证类型          | A. 仅用户名+密码 / B. 用户名+密码，且在 UI 上提示"也可用 Personal Access Token 替代密码"（**推荐**，PAT 更安全） |
| **Q5** | 仓库类型检测规则        | A. `非 github.com` 则展开凭证面板 / B. 只有 URL 格式符合内网 IP 或特定域名才展开 / C. 始终显示凭证面板（可留空） |

---

## 六、不在本期范围内

- SSH 密钥认证（需要服务端文件系统管理，复杂度高）
- GitLab OAuth 授权（需要注册应用，不适合内网私有部署）
- 凭证加密持久化（密钥管理复杂度，本期不做）
- 多凭证管理（每个项目存一套凭证）
