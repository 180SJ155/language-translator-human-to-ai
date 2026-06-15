# 知识库增强 + 反幻觉优化方案

> 文档创建日期：2026-06-16
> 状态：Phase 1 实施中

## 目标

新增「知识库」模块，引入向量检索（RAG）增强 AI 需求分析的准确性，修复澄清阶段丢失代码上下文的问题，并通过溯源标注机制大幅减少幻觉。

---

## 问题诊断

当前系统存在三个核心问题：

### 问题 1: 澄清阶段丢失项目上下文

- `analyze` 阶段调用了 `retrieveCodeContext` 获取代码上下文，注入到 `analyzePrompt` 中
- 但 `chat` 阶段（澄清对话）调用的 `clarifyPrompt` **完全没有注入代码上下文和项目基因信息**，只拼接了对话历史文本
- 这导致 AI 在多轮对话中"失忆"，无法参考实际代码，容易产生幻觉

### 问题 2: 代码检索能力弱

- 现有 `code-context.ts` 使用纯关键词 grep 搜索，依赖 `extractKeywords` 做分词
- 中文需求描述提取的关键词质量差（中文分词不准、停用词不完整）
- 无法理解语义相似性，例如 "用户登录" 无法匹配到 `auth.ts` 中的 `signIn` 函数
- 每次搜索最多扫描 200 个文件，大型项目覆盖不全

### 问题 3: AI 输出缺乏溯源

- AI 生成的 businessLogic 混合了 "从代码中检索到的事实" 和 "AI 自己推理的内容"
- 产品经理无法区分哪些是有依据的、哪些是 AI 臆测的
- 当 AI 臆测内容被确认后，后续生成的 Cursor 指令会基于错误前提

---

## 解决方案：三层优化

### 第一层：修复澄清阶段的上下文注入（快速见效）

**改动文件：**

- `src/lib/ai/prompts.ts` -- 重构 `clarifyPrompt`，增加项目上下文参数
- `src/app/api/requirements/[id]/chat/route.ts` -- 在 POST 中补充代码检索 + 项目基因注入

**具体改动：**

1. `clarifyPrompt` 签名扩展为 `clarifyPrompt(conversationHistory, projectContext, codeContext?)`
2. 在 chat route 的 POST 中，跟 analyze route 一样查询 `projectAnalyses` 获取 `repoDir`，调用 `retrieveCodeContext` 检索相关代码
3. 在 prompt 中加入反幻觉约束规则：
   - "如果以下内容无法从「已有代码参考」或「用户原话」中找到依据，必须用用户的原始措辞生成确认内容"
   - "在 businessLogic 中对每个结论标注来源：[代码依据]、[用户原话]、[AI 推断]"

### 第二层：新增知识库模块 + 向量检索（核心功能）

#### 2.1 数据库层

新增两张表（需要新建 migration）：

```sql
-- 知识条目表
CREATE TABLE knowledge_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  source_type TEXT NOT NULL,  -- 'code_pattern' | 'business_rule' | 'api_doc' | 'decision' | 'manual'
  source_ref TEXT,            -- 来源引用（文件路径、需求ID等）
  metadata JSONB DEFAULT '{}',
  embedding_status TEXT DEFAULT 'pending', -- 'pending' | 'done' | 'error'
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 知识向量表（使用 pgvector）
CREATE TABLE knowledge_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id UUID REFERENCES knowledge_entries(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  chunk_text TEXT NOT NULL,
  embedding vector(1024),  -- 维度取决于 embedding 模型
  model_version TEXT NOT NULL DEFAULT 'text-embedding-v3',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX ON knowledge_embeddings USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

#### 2.2 Embedding 服务

新建 `src/lib/ai/embedding.ts`：

- 复用现有的 provider 体系（DeepSeek / RYC / DashScope 都支持 embedding API）
- 新增环境变量 `EMBEDDING_MODEL`（默认 `text-embedding-v3`）
- 提供 `generateEmbedding(text)` 和 `generateEmbeddings(texts)` 接口

#### 2.3 知识库检索服务

新建 `src/lib/knowledge/retriever.ts`：

- `indexKnowledgeEntry(entry)` -- 将知识条目切分为 chunks，生成 embedding 存入 DB
- `searchKnowledge(query, projectId, topK)` -- 向量相似度搜索 + 关键词搜索的混合检索
- 混合检索策略：
  1. 向量搜索：将 query 生成 embedding，用余弦相似度从 `knowledge_embeddings` 中检索 top-K
  2. 关键词搜索：使用现有 `extractKeywords` 做 PostgreSQL `ILIKE` 搜索
  3. RRF（Reciprocal Rank Fusion）合并两路结果

#### 2.4 智能文本分块

新建 `src/lib/knowledge/chunker.ts`：

不同文件类型采用不同的分块策略：

- **Markdown / Word** -- 按 Heading 层级分块，chunk 前缀带完整 heading 路径
- **PDF** -- 按段落分块，连续短段落合并到 chunk_size 阈值
- **Excel** -- 按 Sheet 分块，每个 Sheet 含表头作为上下文
- **图片** -- 视觉分析结果整体作为一个 chunk
- **代码文件** -- 按函数/类定义分块

统一后处理：
1. chunk > 800 chars → 滑动窗口再切分（overlap 200 chars）
2. chunk < 100 chars → 与相邻 chunk 合并
3. 每个 chunk 生成一个 embedding 向量

#### 2.5 文档上传时自动向量化

修改 `src/app/api/attachments/upload/route.ts`：

文件上传 → 文本提取（现有） → 存入 requirementAttachments（现有） → 异步创建 knowledge_entry → 文本切分 → 生成 embedding → 存入 knowledge_embeddings

采用异步非阻塞模式：上传接口立即返回，向量化在后台完成。

#### 2.6 知识库自动填充

新建 `src/lib/knowledge/auto-indexer.ts`：

- 项目分析完成时自动提取：技术栈决策、核心模块描述、数据流、设计模式
- 需求确认完成时，将确认的业务逻辑作为 `business_rule` 类型存入知识库
- 每条知识条目自动生成 embedding 并存储

#### 2.7 集成到 AI 分析流程

- `analyze/route.ts` -- 在现有 `retrieveCodeContext` 之后，增加 `searchKnowledge` 调用
- `chat/route.ts` -- 同样增加知识库检索，注入到 `clarifyPrompt`
- `prompts.ts` -- 所有 prompt 增加 `knowledgeContext?` 参数

### 第三层：反幻觉机制 + 溯源标注

**Prompt 层面改进：**

在输出格式中增加溯源标注规则，每条业务逻辑结论必须标注来源类型：`[代码依据]`、`[用户原话]`、`[知识库]`、`[AI推断]`。

**前端展示改进：**

- 对 `[AI推断]` 标记的内容高亮显示
- 用户可以一键将 "AI推断" 内容转为澄清问题

**确认单生成改进：**

- `summaryPrompt` 中要求只使用有 "代码依据" 或 "用户原话" 支撑的结论
- AI 推断内容如果未经用户确认，自动降级为 "待确认" 项

---

## 数据流全景

```mermaid
flowchart TB
    subgraph input [输入层]
        UserReq[用户需求文本]
        Attachments[附件/截图]
    end

    subgraph retrieval [检索层]
        CodeSearch[代码检索\n现有keyword+优化]
        KBSearch[知识库向量检索\npgvector]
        Hybrid[混合检索\nRRF融合]
    end

    subgraph knowledge [知识库]
        KB_Code[代码模式知识]
        KB_Business[业务规则知识]
        KB_API[API文档知识]
        KB_Decision[历史决策知识]
        KB_Doc[项目文档\nPRD/原型/设计稿]
    end

    subgraph ai [AI分析层]
        AnalyzePrompt[分析Prompt\n含知识上下文+溯源约束]
        ClarifyPrompt[澄清Prompt\n含知识上下文+溯源约束]
        SummaryPrompt[确认单Prompt\n仅含有依据的结论]
    end

    subgraph output [输出层]
        BusinessLogic[业务逻辑\n含溯源标注]
        ConfirmDoc[需求确认单\n零幻觉]
    end

    UserReq --> CodeSearch
    UserReq --> KBSearch
    CodeSearch --> Hybrid
    KBSearch --> Hybrid
    KB_Code --> KBSearch
    KB_Business --> KBSearch
    KB_API --> KBSearch
    KB_Decision --> KBSearch
    KB_Doc --> KBSearch
    Hybrid --> AnalyzePrompt
    Hybrid --> ClarifyPrompt
    Attachments --> AnalyzePrompt
    AnalyzePrompt --> BusinessLogic
    ClarifyPrompt --> BusinessLogic
    BusinessLogic --> SummaryPrompt
    SummaryPrompt --> ConfirmDoc
```

---

## 知识库作为项目文档管理中心

`source_type` 字段支持以下分类：

| source_type | 说明 | 来源 |
|-------------|------|------|
| `code_pattern` | 代码模式/架构 | 项目分析自动提取 |
| `business_rule` | 业务规则 | 需求确认后自动沉淀 |
| `api_doc` | API 文档 | 项目分析自动提取 |
| `decision` | 技术/业务决策 | 需求对话中确认的决策 |
| `requirement_doc` | 需求文档 (PRD) | 用户上传 Word/PDF/MD |
| `prototype` | 原型说明 | 用户上传图片 + 视觉分析 |
| `design_spec` | 设计规范 | 用户上传设计稿/文档 |
| `manual` | 手动录入 | 用户在知识库 UI 手动添加 |

---

## 健壮性评估与风险应对

### 方案优势

1. **零额外基础设施** -- pgvector 是 PostgreSQL 原生扩展，不引入独立服务
2. **混合检索双保险** -- 向量搜索找语义相似，关键词搜索找精确匹配
3. **渐进式架构** -- 三阶段每阶段独立可用
4. **知识自动积累** -- 用得越多越精准
5. **向后兼容** -- 现有关键词检索保留不动

### 已知弊端与应对策略

| 弊端 | 影响 | 应对策略 |
|------|------|---------|
| Embedding 模型绑定 | 换模型需全量重建向量 | `model_version` 字段 + 批量重建脚本 |
| Embedding API 成本 | 每次上传/分析消耗 token | DashScope `text-embedding-v3` 成本极低（0.7元/百万token） |
| 分块策略影响检索质量 | 切太粗/太细 | 重叠滑动窗口 + 保留父级标题前缀 |
| pgvector 大规模性能 | 超 50 万条时变慢 | 可升级 HNSW 索引 |
| 向量化延迟 | 上传等待 | 异步非阻塞模式 |

---

## 实施注意事项

1. **PostgreSQL 镜像更换**：Docker 中 `postgres:16-alpine` → `pgvector/pgvector:pg16`
2. **Embedding API 选择**：推荐 DashScope `text-embedding-v3`（1024 维，中文效果好）
3. **已有项目冷启动**：提供"重建知识库"按钮
4. **向量维度锁定**：一旦选定模型维度即固定，通过 `model_version` 管理升级
5. **Prompt 长度控制**：知识库检索注入上限 8000 chars

---

## 涉及的文件清单

**修改文件：**

- `src/lib/db/schema.ts` -- 新增 knowledge_entries、knowledge_embeddings 表
- `src/lib/ai/prompts.ts` -- 重构所有 prompt，增加知识上下文 + 溯源约束
- `src/app/api/requirements/[id]/analyze/route.ts` -- 集成知识库检索
- `src/app/api/requirements/[id]/chat/route.ts` -- 补充代码上下文 + 知识库检索
- `src/app/api/requirements/[id]/confirm/route.ts` -- 确认单反幻觉优化 + 确认后知识沉淀
- `src/app/api/attachments/upload/route.ts` -- 上传后异步触发知识库向量化
- `src/lib/ai/providers.ts` -- 新增 embedding 客户端配置
- `docker-compose.yml` -- PostgreSQL 镜像更换

**新建文件：**

- `src/lib/ai/embedding.ts` -- Embedding 生成服务
- `src/lib/knowledge/retriever.ts` -- 知识库混合检索服务
- `src/lib/knowledge/chunker.ts` -- 智能文本分块服务
- `src/lib/knowledge/auto-indexer.ts` -- 知识库自动填充

---

## 实施优先级

- **Phase 1（立即见效）**: 修复 clarifyPrompt 缺失代码上下文 + 增加反幻觉 prompt 约束 + 溯源标注
- **Phase 2（核心功能）**: 知识库基础设施 + 向量检索 + 文档上传向量化 + 自动填充 + 集成到分析流程
- **Phase 3（体验优化）**: 知识库管理 UI + 前端溯源高亮 + AI 推断转澄清问题
