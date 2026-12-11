# 技能库 · DSH Skill Library

一个 [DeepSeek Harness](https://github.com/deepseek-ai) 插件：把 `~/.dsh/skills` 下的个人技能和内置技能收进一个**按工作阶段分类、带中文介绍**的面板里，打开时以半透明界面盖住左侧栏，对话区始终可见。

![skill library](icon.svg)

## 功能

- **分类浏览**：按工作阶段分成六类 —— 规划与评审、实现与协作、调试与排障、设计与前端、文档与办公、技能·插件·记忆；另有「我的技能」（跨分类聚合个人技能）和「内置技能」两个入口。
- **中文介绍**：每个技能都有中文名和一句话介绍。内置了常用技能的中文种子；没收录的可以在详情页里点「AI 重写介绍」，用当前默认模型生成。
- **同屏使用**：点侧栏「技能库」图标，面板覆盖左侧栏那一列（宽度按侧栏实时测量），对话与技能库同时可见；`Esc` 或右上角 `×` 收起。
- **收藏置顶**：列表里点星标收藏，收藏的技能排在分类最前面。
- **详情页**：查看/编辑中文名、介绍、分类，查看英文原文描述、来源、路径、调用权限，展开 `SKILL.md` 原文，一键复制 `/name` 调用指令，或在文件管理器中打开技能目录。
- **可编辑的元数据**：中文名、介绍、分类、收藏只写插件自己的 `meta.json`，**不会改动任何 `SKILL.md`**。

## 安装

1. 把本目录放到：

   ```text
   ~/.dsh/local-plugins/skill-library
   ```

2. 在 profile 的 `cordis.patch.yml`（例如 `~/.dsh/profiles/desktop/cordis.patch.yml`）里插入条目：

   ```yaml
   - insert:
       - id: skill-library
         name: '@local/skill-library'
   ```

3. 重启 Harness（或在「插件」页里重新加载），侧栏会出现「技能库」图标。

## 结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半场：注册 `/skill-library/api`，读取技能、写中文元数据、调用默认模型生成介绍、打开目录 |
| `client.js` | Client 半场：侧栏图标 + `shell.overlay` 面板 + 列表/详情 UI |
| `locale/zh.json`、`locale/en.json` | 插件管理页显示的名称与说明 |
| `cordis.patch.yml` | 随插件分发的 bundle patch |

## HTTP API

所有路由挂在 `/skill-library/api` 下：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/state` | 技能列表、分类、统计、中文元数据 |
| `GET` | `/skill?name=` | 读取某个技能的 `SKILL.md` 原文 |
| `POST` | `/meta` | 保存中文名、中文介绍、分类、收藏 |
| `POST` | `/generate` | 用默认模型生成中文名/介绍/分类 |
| `POST` | `/reveal` | 在文件管理器中打开技能目录 |

## 数据与隐私

- 中文元数据保存在 `~/.dsh/skill-library/meta.json`，只在本机。
- 「AI 重写介绍」会把技能的英文描述发给当前默认模型，除此之外没有任何网络请求。

## 已知限制

- 只合并全局技能层；通过 preset 挂载的技能（例如 `cordis-plugin-development`）暂不显示。
- 依赖 DSH 的 `sidebar.panellist` 和 `shell.overlay` 插槽，Harness 版本过旧时面板不会出现。
