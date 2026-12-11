/**
 * 技能库（Skill Library）Host 半场。
 *
 * 职责：
 * 1. 通过 Host `skills` 服务扫描全部技能（个人 skills 目录 + 内置/插件技能）；
 * 2. 合并本地中文元数据（~/.dsh/skill-library/meta.json）：中文名、中文介绍、分类、收藏；
 * 3. 通过 webServer 前缀路由 `/skill-library/api` 向 Client 半场提供 JSON 数据；
 * 4. 缺失中文介绍时，用默认模型生成并落盘。
 */
import { readFile, writeFile, mkdir, rename, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const inject = ['webServer'];

const API_PREFIX = '/skill-library/api';
const META_DIR = join(homedir(), '.dsh', 'skill-library');
const META_FILE = join(META_DIR, 'meta.json');

/** 六个固定分类（按工作阶段划分）。 */
export const CATEGORIES = [
  { id: 'plan', label: '规划与评审' },
  { id: 'build', label: '实现与协作' },
  { id: 'debug', label: '调试与排障' },
  { id: 'design', label: '设计与前端' },
  { id: 'docs', label: '文档与办公' },
  { id: 'meta', label: '技能·插件·记忆' },
  { id: 'other', label: '未分类' },
];

const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

/**
 * 已内置技能的种子数据：中文名、中文介绍、分类。
 * 只作为默认值；用户在界面上改过的内容（meta.json）优先。
 */
const SEED = {
  'agent-experience': ['经验沉淀', '把工具、技能与上下文的经验写成可复用的规范，让模型更容易发现并正确使用能力。', 'meta'],
  'apple-design': ['苹果设计规范', '按 Apple 人机界面指南评审和改进 iOS、macOS 界面，覆盖无障碍、排版、配色与深色模式。', 'design'],
  'archify': ['架构可视化', '把需求或 Mermaid 变成可交互的架构、时序、数据流、状态与 ER 图，并可导出图片。', 'design'],
  'brainstorming': ['需求发散', '动手前先把想法摊开：澄清目标、约束与备选方案，避免一头扎进实现。', 'plan'],
  'cordis-composition-reference': ['组合配置速查', '查阅 Loader 的 YAML 方言与可安装插件包清单，用来编写或阅读 bundle patch 与预设。', 'meta'],
  'cordis-plugin-development': ['插件开发', '在当前 Harness 里设计、安装、开关、配置和调试插件、页面、面板与 MCP 连接。', 'meta'],
  'diagnose-windows-sandbox-acl': ['沙箱权限诊断', 'Windows 上出现沙箱拒绝访问时，逐级检查并修复路径 ACL，区分真故障与预期限制。', 'debug'],
  'diagnosing-superpowers': ['流程复盘', '当一次任务出现重复劳动、跑偏、超时或“为什么不生效”时，定位原因并整理成可提交的报告。', 'debug'],
  'dispatching-parallel-agents': ['并行分派', '把互不依赖的工作拆给多个子代理并行推进，自己只做汇总与决策。', 'build'],
  'editing-cordis-compositions': ['预设编辑', '创建、修改与验证 agent 预设等 Cordis 组合，判断该放 Host 还是预设并确认能挂载。', 'meta'],
  'executing-plans': ['按计划执行', '由你本人按既定实施计划逐步落地代码，边做边核对验收标准。', 'build'],
  'find-skill': ['找现成技能', '当需要的能力还没装时，去官方市场、GitHub 与精选清单里找匹配的社区技能。', 'meta'],
  'finishing-a-development-branch': ['分支收尾', '实现与测试都通过后，决定如何合并、清理或保留这条开发分支。', 'build'],
  'frontend-design': ['前端视觉设计', '为新界面或改版确定有辨识度的视觉方向：字体、配色、层次与组件气质。', 'design'],
  'grill-me': ['方案拷问', '用连环提问把计划逐条逼问清楚，直到双方对设计达成一致理解。', 'plan'],
  'office': ['Office 总入口', '创建、编辑、检查与转换 Word、Excel、PPT 和 PDF 时，先从这里选对工作流。', 'docs'],
  'office-docx': ['Word 文档', '创建、读取、编辑并校验 .docx 文档结构与内容。', 'docs'],
  'office-export-pdf': ['导出 PDF', '用 LibreOffice Kit 把 Office 文档转换成要求的 PDF 并核对结果。', 'docs'],
  'office-pptx': ['PPT 演示', '创建、读取、编辑并校验 .pptx 演示文稿。', 'docs'],
  'office-recalculate': ['表格重算', '刷新电子表格公式缓存并用 LibreOffice Kit 校验计算值。', 'docs'],
  'office-render': ['文档渲染', '把文档渲染成图片，检查真实排版效果而不是只看源码。', 'docs'],
  'office-xlsx': ['Excel 表格', '读取、创建、编辑并校验 .xlsx 工作簿、数据与公式。', 'docs'],
  'openmaic': ['互动课堂', '搭建、生成和扩展 OpenMAIC 多智能体互动课堂，含本地启动与二次开发。', 'meta'],
  'openviking-memory': ['长期记忆', '读写 OpenViking 持久上下文（记忆、资源、技能），找回跨会话的历史与约定。', 'meta'],
  'openviking-rule-search': ['规则检索', '检索适用的 OpenViking 规则并在行动前核对是否符合约束。', 'meta'],
  'openviking-skills': ['OpenViking 技能', '在 OpenViking 中查找、创建、安装、分享、更新与迁移技能。', 'meta'],
  'ov-experience-memory': ['经验检索', '在执行多步或高风险操作前，先翻出以往的操作经验避免重复踩坑。', 'meta'],
  'ov-memory-doctor': ['记忆排障', 'OpenViking 记忆不工作时，逐项检查插件、配置、MCP 服务与连接状态。', 'meta'],
  'receiving-code-review': ['接受评审', '收到代码评审意见后，先验证再修改，不盲从、不敷衍。', 'plan'],
  'requesting-code-review': ['请求评审', '完成功能或合并前，发起一次有针对性的代码评审以确认质量。', 'plan'],
  'subagent-driven-development': ['子代理开发', '把独立任务分派给子代理按计划实现，主线程负责编排与验收。', 'build'],
  'systematic-debugging': ['系统化调试', '遇到缺陷、测试失败或异常行为时，先定位根因再改代码。', 'debug'],
  'test-driven-development': ['测试先行', '写实现之前先写会失败的测试，用测试驱动出正确的实现。', 'build'],
  'transitions-dev': ['动效细节', '为通知、弹窗、抽屉、标签切换等补上克制而顺滑的 CSS 过渡动效。', 'design'],
  'using-git-worktrees': ['工作区隔离', '开始一条特性分支前，用 worktree 或原生工具隔离出独立工作区。', 'build'],
  'using-superpowers': ['技能使用总则', '任何对话开始时先判断该调用哪些技能，保证按已有方法做事。', 'meta'],
  'verification-before-completion': ['完成前验证', '声称“完成/修好/通过”之前，必须先跑验证命令并看到真实结果。', 'plan'],
  'writing-plans': ['写实施计划', '有了规格与需求之后、动手写代码之前，先产出分步可执行的计划。', 'plan'],
  'writing-skills': ['编写技能', '创建或修改技能文件，并在部署前验证它真的能被正确触发和执行。', 'meta'],
};

/** 名称关键词兜底分类（未知技能）。 */
const KEYWORD_RULES = [
  [/office|docx|pptx|xlsx|pdf|word|excel|powerpoint|slide|sheet|document/i, 'docs'],
  [/design|ui|ux|css|style|theme|layout|frontend|animation|motion|apple|figma|diagram|arch/i, 'design'],
  [/debug|diagnos|troubleshoot|fix|error|log|trace|sandbox|acl|doctor/i, 'debug'],
  [/test|build|implement|refactor|commit|branch|worktree|merge|agent|subagent|git/i, 'build'],
  [/plan|review|brainstorm|grill|spec|requirement|verify|verification|audit/i, 'plan'],
  [/plugin|cordis|skill|memory|context|viking|harness|config|preset/i, 'meta'],
];

function inferCategory(skill) {
  const text = `${skill.name} ${skill.description ?? ''}`;
  for (const [re, category] of KEYWORD_RULES) if (re.test(text)) return category;
  return 'other';
}

function sourceLabel(source) {
  switch (source) {
    case 'user-dsh':
    case 'user-agents':
      return '个人';
    case 'project-dsh':
    case 'project-agents':
      return '项目';
    case 'runtime':
      return '插件';
    case 'custom':
      return '自定义';
    case 'preset':
      return '预设';
    case 'bundled':
      return '内置';
    default:
      return '其他';
  }
}

function isBuiltin(source) {
  return source === 'bundled' || source === 'runtime' || source === 'custom' || source === 'preset';
}

/** “我的技能”交叉分类只收用户自己加进 ~/.dsh/skills 的技能。 */
function isPersonal(source) {
  return source === 'user-dsh' || source === 'user-agents';
}

/**
 * agent 预设自带的技能不在 global 层，`skills.list()` 看不到。
 * 这里直接从预设包目录读取，补进技能库（标记为“预设”）。
 */
const PRESET_PACKAGE = '@deepseek-ai/dsh-agent-preset';

function stripQuotes(value) {
  const text = value.trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1);
  }
  return text;
}

/** 只解析 SKILL.md 顶部的单行 frontmatter 字段。 */
function parseFrontmatter(raw) {
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.startsWith('---')) return {};
  const end = text.indexOf('\n---', 3);
  if (end < 0) return {};
  const head = text.slice(3, end);
  const data = {};
  for (const line of head.split(/\r?\n/)) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!match) continue;
    const value = stripQuotes(match[2]);
    if (value) data[match[1]] = value;
  }
  return data;
}

/** 去掉 SKILL.md 顶部的 frontmatter，只留正文。 */
function stripFrontmatter(raw) {
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.startsWith('---')) return text;
  const end = text.indexOf('\n---', 3);
  if (end < 0) return text;
  return text.slice(end + 4).replace(/^(?:\r?\n)+/, '');
}

async function isDirectory(path) {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function findPresetRoots() {
  const roots = [];
  const candidates = [];
  try {
    const url = import.meta.resolve(`${PRESET_PACKAGE}/package.json`);
    if (typeof url === 'string') candidates.push(dirname(fileURLToPath(url)));
  } catch {
    /* ignore */
  }
  try {
    candidates.push(dirname(createRequire(import.meta.url).resolve(`${PRESET_PACKAGE}/package.json`)));
  } catch {
    /* ignore */
  }
  const segments = PRESET_PACKAGE.split('/');
  const bases = [process.resourcesPath, process.execPath ? dirname(process.execPath) : ''].filter(Boolean);
  for (const base of bases) {
    candidates.push(join(base, 'app.asar', 'dsh', 'node_modules', ...segments));
    candidates.push(join(base, 'dsh', 'node_modules', ...segments));
    candidates.push(join(base, 'resources', 'app.asar', 'dsh', 'node_modules', ...segments));
  }
  for (const candidate of candidates) {
    if (roots.includes(candidate)) continue;
    if (await isDirectory(candidate)) roots.push(candidate);
  }
  return roots;
}

let presetCache;

async function presetSkills() {
  if (presetCache) return presetCache;
  const roots = await findPresetRoots();
  const skills = [];
  for (const root of roots) {
    const dir = join(root, 'skills');
    if (!(await isDirectory(dir))) continue;
    let entries = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const path = join(dir, entry.name, 'SKILL.md');
      let raw;
      try {
        raw = await readFile(path, 'utf8');
      } catch {
        continue;
      }
      const data = parseFrontmatter(raw);
      const name = (data.name || entry.name).trim();
      if (!name || skills.some((item) => item.name === name)) continue;
      skills.push({
        name,
        description: stripQuotes(data.description ?? ''),
        whenToUse: stripQuotes(data.whenToUse ?? ''),
        path,
        source: 'preset',
        provider: 'agent-preset',
        invocation: { modelInvocable: true, userInvocable: true },
      });
    }
  }
  presetCache = skills.length > 0 ? skills : undefined;
  return skills;
}

function mergeSkills(summaries, presets) {
  const names = new Set(summaries.map((item) => item.name));
  return [...summaries, ...presets.filter((item) => !names.has(item.name))];
}

async function allSummaries(ctx) {
  const [summaries, presets] = await Promise.all([listSkills(ctx), presetSkills()]);
  return mergeSkills(summaries, presets);
}

async function readMeta() {
  try {
    const raw = await readFile(META_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      skills: parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : {},
    };
  } catch {
    return { version: 1, updatedAt: '', skills: {} };
  }
}

async function writeMeta(meta) {
  await mkdir(META_DIR, { recursive: true });
  const next = { ...meta, version: 1, updatedAt: new Date().toISOString() };
  const tmp = `${META_FILE}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  await rename(tmp, META_FILE);
  return next;
}

/** 把 SkillSummary + 元数据合成一条界面记录。 */
function toRow(summary, meta) {
  const entry = meta.skills[summary.name] ?? {};
  const seed = SEED[summary.name];
  const seedCategory = seed?.[2];
  const category = CATEGORY_IDS.has(entry.category) ? entry.category : seedCategory ?? inferCategory(summary);
  return {
    name: summary.name,
    titleZh: (entry.titleZh || seed?.[0] || summary.name).trim(),
    descZh: (entry.descZh || seed?.[1] || '').trim(),
    category,
    favorite: entry.favorite === true,
    source: summary.source,
    sourceLabel: sourceLabel(summary.source),
    builtin: isBuiltin(summary.source),
    personal: isPersonal(summary.source),
    description: (summary.description ?? '').trim(),
    whenToUse: (summary.whenToUse ?? '').trim(),
    path: summary.path ?? '',
    invocation: summary.invocation ?? { modelInvocable: true, userInvocable: true },
    hasZh: Boolean((entry.descZh || seed?.[1] || '').trim()),
  };
}

function listSkills(ctx) {
  const skills = ctx.get('skills');
  if (!skills) throw new Error('skills 服务不可用');
  return skills.list();
}

async function buildState(ctx) {
  const meta = await readMeta();
  const summaries = await allSummaries(ctx);
  const rows = summaries.map((summary) => toRow(summary, meta));
  rows.sort((a, b) => a.titleZh.localeCompare(b.titleZh, 'zh-Hans-CN'));
  const counts = {};
  for (const row of rows) counts[row.category] = (counts[row.category] ?? 0) + 1;
  counts.mine = rows.filter((row) => row.personal).length;
  return {
    skills: rows,
    categories: CATEGORIES.filter((c) => c.id !== 'other' || counts.other > 0),
    counts,
    stats: {
      total: rows.length,
      personal: rows.filter((r) => !r.builtin).length,
      mine: counts.mine,
      builtin: rows.filter((r) => r.builtin).length,
      missingZh: rows.filter((r) => !r.hasZh).length,
      favorites: rows.filter((r) => r.favorite).length,
    },
    meta: { updatedAt: meta.updatedAt },
  };
}

function defaultModel(ctx) {
  const model = ctx.get('agentDefaultModel');
  try {
    const selection = model?.currentSelection?.();
    if (selection && typeof selection.provider === 'string' && typeof selection.model === 'string') {
      return { provider: selection.provider, model: selection.model };
    }
    if (selection && typeof selection.provider === 'string' && typeof selection.modelId === 'string') {
      return { provider: selection.provider, model: selection.modelId };
    }
  } catch {
    /* ignore */
  }
  return undefined;
}

const AI_SYSTEM = [
  '你在为一个 AI 技能库补全中文元数据。',
  '输入是技能的英文标识与英文描述。你需要输出该技能的中文名称、中文介绍和分类。',
  '只输出 JSON，不要输出解释、代码块或多余文字。',
].join('\n');

function aiPrompt(skill) {
  return [
    `技能标识：${skill.name}`,
    `英文描述：${skill.description || '(无)'}`,
    skill.whenToUse ? `使用时机：${skill.whenToUse}` : '',
    '',
    '输出 JSON，字段为：',
    '- titleZh：中文名称，2 到 8 个汉字，像一个功能名，不要直译成句子；',
    '- descZh：中文介绍，一到两句、不超过 60 字，说明它做什么、什么时候用；',
    '- category：必须是 plan / build / debug / design / docs / meta 之一；',
    '  plan=规划与评审，build=实现与协作，debug=调试与排障，design=设计与前端，docs=文档与办公，meta=技能·插件·记忆。',
  ]
    .filter(Boolean)
    .join('\n');
}

function parseAiJson(text) {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON');
  const value = JSON.parse(cleaned.slice(start, end + 1));
  const titleZh = typeof value.titleZh === 'string' ? value.titleZh.trim() : '';
  const descZh = typeof value.descZh === 'string' ? value.descZh.trim() : '';
  const category = CATEGORY_IDS.has(value.category) ? value.category : '';
  if (!descZh) throw new Error('模型没有返回中文介绍');
  return { titleZh, descZh, category };
}

async function generateZh(ctx, name) {
  const skills = ctx.get('skills');
  const llm = ctx.get('llm');
  if (!skills) throw new Error('skills 服务不可用');
  if (!llm) throw new Error('llm 服务不可用');
  const target = defaultModel(ctx);
  if (!target) throw new Error('没有取到默认模型，无法生成中文介绍');
  const definition = (await skills.get(name)) ?? (await presetSkills()).find((item) => item.name === name);
  if (!definition) throw new Error(`找不到技能 ${name}`);

  const options = {
    provider: target.provider,
    model: target.model,
    system: AI_SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: aiPrompt({
              name: definition.name,
              description: definition.description ?? '',
              whenToUse: definition.whenToUse ?? '',
            }),
          },
        ],
      },
    ],
    temperature: 0.2,
    maxTokens: 400,
  };

  let text = '';
  for await (const chunk of llm.stream(options)) {
    if (chunk?.type === 'text-delta') text += chunk.text;
    else if (chunk?.type === 'finish' && chunk.reason?.kind === 'error') {
      throw new Error(chunk.reason.failure?.message ?? '模型调用失败');
    }
  }
  return parseAiJson(text);
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function openFolder(dir) {
  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      execFile('explorer.exe', [dir], (error) => (error ? reject(error) : resolve()));
      return;
    }
    const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
    execFile(command, [dir], (error) => (error ? reject(error) : resolve()));
  });
}

function makeHandler(ctx) {
  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const route = url.pathname.slice(API_PREFIX.length) || '/';
      const method = req.method ?? 'GET';

      if (method === 'GET' && (route === '/state' || route === '/')) {
        sendJson(res, 200, await buildState(ctx));
        return;
      }

      if (method === 'GET' && route === '/skill') {
        const name = url.searchParams.get('name') ?? '';
        const skills = ctx.get('skills');
        const definition = skills ? await skills.get(name) : undefined;
        if (definition) {
          sendJson(res, 200, {
            name: definition.name,
            content: definition.content ?? '',
            resourceBase: definition.resourceBase ?? '',
          });
          return;
        }
        const preset = (await presetSkills()).find((item) => item.name === name);
        if (preset) {
          let content = '';
          try {
            content = await readFile(preset.path, 'utf8');
          } catch {
            /* ignore */
          }
          sendJson(res, 200, {
            name: preset.name,
            content: stripFrontmatter(content),
            resourceBase: { kind: 'directory', path: dirname(preset.path) },
          });
          return;
        }
        sendJson(res, 404, { error: `找不到技能 ${name}` });
        return;
      }

      if (method === 'POST' && route === '/meta') {
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name : '';
        const patch = body.patch && typeof body.patch === 'object' ? body.patch : {};
        if (!name) {
          sendJson(res, 400, { error: '缺少技能名' });
          return;
        }
        const meta = await readMeta();
        const current = meta.skills[name] ?? {};
        const next = { ...current };
        if (typeof patch.titleZh === 'string') next.titleZh = patch.titleZh.trim().slice(0, 40);
        if (typeof patch.descZh === 'string') next.descZh = patch.descZh.trim().slice(0, 300);
        if (CATEGORY_IDS.has(patch.category) && patch.category !== 'other') next.category = patch.category;
        if (typeof patch.favorite === 'boolean') next.favorite = patch.favorite;
        meta.skills[name] = next;
        const saved = await writeMeta(meta);
        const summaries = await allSummaries(ctx);
        const summary = summaries.find((item) => item.name === name);
        sendJson(res, 200, {
          ok: true,
          skill: summary ? toRow(summary, saved) : undefined,
          updatedAt: saved.updatedAt,
        });
        return;
      }

      if (method === 'POST' && route === '/generate') {
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name : '';
        if (!name) {
          sendJson(res, 400, { error: '缺少技能名' });
          return;
        }
        const generated = await generateZh(ctx, name);
        const meta = await readMeta();
        const current = meta.skills[name] ?? {};
        meta.skills[name] = {
          ...current,
          titleZh: generated.titleZh || current.titleZh,
          descZh: generated.descZh,
          category: generated.category || current.category,
        };
        const saved = await writeMeta(meta);
        const summaries = await allSummaries(ctx);
        const summary = summaries.find((item) => item.name === name);
        sendJson(res, 200, {
          ok: true,
          skill: summary ? toRow(summary, saved) : undefined,
          updatedAt: saved.updatedAt,
        });
        return;
      }

      if (method === 'POST' && route === '/reveal') {
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name : '';
        const summaries = await allSummaries(ctx);
        const summary = summaries.find((item) => item.name === name);
        if (!summary?.path) {
          sendJson(res, 404, { error: '该技能没有可打开的目录' });
          return;
        }
        await openFolder(dirname(summary.path));
        sendJson(res, 200, { ok: true, dir: dirname(summary.path) });
        return;
      }

      if (method === 'GET' && route === '/probe') {
        const roots = await findPresetRoots();
        const presets = await presetSkills();
        sendJson(res, 200, {
          roots,
          presets: presets.map((item) => ({ name: item.name, path: item.path })),
          resourcesPath: process.resourcesPath ?? '',
          execPath: process.execPath ?? '',
        });
        return;
      }

      sendJson(res, 404, { error: `未知接口 ${method} ${route}` });
    } catch (error) {
      sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  };
}

export function apply(ctx) {
  const handler = makeHandler(ctx);
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler }));
}
