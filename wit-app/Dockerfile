# ── Stage 1: 依赖安装 ──────────────────────────────────
FROM node:22-alpine AS deps
# 换阿里云 Alpine 镜像源（解决内网 DNS 无法访问官方源的问题）
RUN sed -i 's/dl-cdn.alpinelinux.org/mirrors.aliyun.com/g' /etc/apk/repositories \
    && apk add --no-cache libc6-compat git
WORKDIR /app

# 安装 pnpm（使用 npmmirror 加速）
RUN npm config set registry https://registry.npmmirror.com \
    && npm install -g pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# --ignore-scripts skips post-install build scripts (esbuild/sharp/unrs-resolver)
# to avoid ERR_PNPM_IGNORED_BUILDS in pnpm v10 headless environments.
# Rebuild only the packages that actually need native compilation.
RUN pnpm install --frozen-lockfile --ignore-scripts && \
    pnpm rebuild esbuild sharp unrs-resolver

# ── Stage 2: 构建 ───────────────────────────────────────
FROM node:22-alpine AS builder
RUN npm config set registry https://registry.npmmirror.com \
    && npm install -g pnpm
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# 构建时需要 DATABASE_URL 占位（实际值运行时注入）
ENV DATABASE_URL=postgresql://placeholder:placeholder@placeholder/placeholder
ENV NEXTAUTH_SECRET=build-placeholder
ENV NEXTAUTH_URL=http://localhost:3000

RUN pnpm build

# ── Stage 3: 运行时镜像（最小体积）────────────────────
FROM node:22-alpine AS runner
# 换阿里云 Alpine 镜像源，并全局安装 tsx（用于运行 seed.ts）
RUN sed -i 's/dl-cdn.alpinelinux.org/mirrors.aliyun.com/g' /etc/apk/repositories \
    && apk add --no-cache git \
    && npm config set registry https://registry.npmmirror.com \
    && npm install -g tsx

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# 创建非 root 用户运行应用
RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs \
    && mkdir -p /tmp/wit-repos \
    && chown nextjs:nodejs /tmp/wit-repos

# 复制构建产物
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# 复制数据库迁移文件（部署时执行迁移用）
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/src ./src

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME=0.0.0.0

CMD ["node", "server.js"]
