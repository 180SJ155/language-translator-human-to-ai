# 待优化方案：通知系统升级

> 日期：2026-06-09
> 状态：待优化（方案规划中）
> 优先级：高

---

## 一、当前痛点

目前使用 Server酱（sctapi.ftqq.com）发送微信通知。

**免费版限制**：
- 每天最多 5 次推送
- 实际场景中，一个需求执行（成功/失败）就消耗 1 次，批量执行 + 汇总再加 1 次
- 5 个需求就会用完当天额度
- 超出后通知静默失败，可能错过重要的执行结果

**当前通知代码**：`scheduler/src/notifier.ts`
- 单通道：仅支持 Server酱
- 每次执行完成发送一条详细通知
- 批量执行结束发送一条汇总通知

---

## 二、备选方案对比

| 方案 | 免费额度 | 推送方式 | 支持 Markdown | 团队协作 | 接入难度 |
|------|----------|----------|---------------|----------|----------|
| Server酱（当前） | 5 次/天 | 微信服务号 | 支持 | 不支持 | 已接入 |
| Server酱 PRO | 无限（49元/年） | 微信服务号 | 支持 | 不支持 | 改 Key 即可 |
| **企业微信群机器人** | **无限（20次/分钟）** | **企业微信群** | **支持** | **天然支持** | **低** |
| PushPlus | 200 次/天 | 微信/邮件/webhook | 支持 | 部分支持 | 低 |
| Bark | 无限 | iOS 推送 | 不支持 | 不支持 | 低（仅 iOS） |
| 钉钉机器人 | 无限（20次/分钟） | 钉钉群 | 支持 | 天然支持 | 低 |
| 飞书机器人 | 无限 | 飞书群 | 支持富文本 | 天然支持 | 低 |
| 邮件（SMTP） | 无限 | 邮箱 | HTML | 支持 | 中 |
| WIT 站内通知 | 无限 | Web 浏览器 | 自定义 | 支持 | 中 |

---

## 三、推荐方案

### 首选：企业微信群机器人

**理由**：
- 免费、无限次（每分钟限 20 条，完全够用）
- 团队天然使用企业微信，不需要额外安装任何东西
- 支持 Markdown 格式，通知内容可以保持丰富
- Webhook 方式接入，无需 APP 审批，5 分钟完成
- 支持 @指定人、@所有人

**接入方式**：
1. 在企业微信中创建群聊（或使用已有的项目群）
2. 群设置 → 群机器人 → 添加机器人 → 获取 Webhook URL
3. 配置到 `scheduler/.env` 中

**Webhook 调用示例**：
```
POST https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxxxx
Content-Type: application/json

{
  "msgtype": "markdown",
  "markdown": {
    "content": "## [WIT] 任务执行完成\n> 任务：用户注册页面\n> 分支：`wit/task-a1b2c3d4`\n> 评级：**A**\n\n请 checkout 该分支进行审核。"
  }
}
```

### 备选：PushPlus（个人场景补充）

**理由**：
- 免费 200 次/天，作为个人通知渠道完全够用
- 支持推送到微信个人（不需要企业微信）
- 可作为企业微信机器人的补充，满足非工作时间通知需求

---

## 四、架构设计：多通道通知系统

将 `notifier.ts` 从单通道改为多通道架构，支持同时配置多个通知渠道。

### 4.1 配置设计

```typescript
// scheduler/src/config.ts
notify: {
  enabled: true,
  channels: [
    {
      type: "wecom_bot",           // 企业微信群机器人
      webhookUrl: process.env.WECOM_WEBHOOK_URL,
      mentionUsers: ["@all"],      // 可选：@指定人
    },
    {
      type: "pushplus",            // PushPlus
      token: process.env.PUSHPLUS_TOKEN,
    },
    {
      type: "serverchan",          // Server酱（保留兼容）
      key: process.env.SERVERCHAN_KEY,
    },
  ],
}
```

### 4.2 通道实现

```
notifier.ts
├── send(payload)           // 入口：遍历所有已配置的通道
├── sendToWecomBot()        // 企业微信群机器人
├── sendToPushPlus()        // PushPlus
├── sendToServerChan()      // Server酱（现有）
└── sendBatchSummary()      // 批量汇总（调用 send）
```

每个通道独立 try-catch，一个通道失败不影响其他通道。

### 4.3 消息格式适配

不同通道的 Markdown 语法略有差异，需要做适配：

| 特性 | Server酱 | 企业微信机器人 | PushPlus |
|------|----------|----------------|----------|
| 标题 | 独立字段 | 无（正文中写） | 独立字段 |
| Markdown | 标准 | 微信子集（支持 #、>、`、**） | 标准 |
| 代码块 | 支持 | 不支持（用 ` 行内代码替代） | 支持 |
| 最大长度 | 无明确限制 | 4096 字节 | 无明确限制 |

---

## 五、实施路线

| 阶段 | 内容 | 预计工时 |
|------|------|----------|
| Phase 1 | 接入企业微信群机器人（替代 Server酱 作为主通道） | 1h |
| Phase 2 | 重构 notifier.ts 为多通道架构 | 2h |
| Phase 3 | 接入 PushPlus 作为备用通道（可选） | 0.5h |
| Phase 4 | 配置文档更新（.env.example、README） | 0.5h |

**前提条件**：
- 团队使用企业微信（如果使用钉钉/飞书，替换为对应机器人即可）
- 在企业微信群中创建机器人并获取 Webhook URL

---

## 六、迁移策略

1. 先接入企业微信机器人，与 Server酱 并行运行
2. 验证企业微信通知稳定后，将 Server酱 降级为备用通道
3. 最终配置：企业微信（主） + PushPlus（个人备用，可选）
