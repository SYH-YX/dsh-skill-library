/**
 * 技能库（Skill Library）Client 半场：侧栏“技能库”图标 + 全高三分栏页面。
 *
 * 数据全部来自 Host 半场的 /skill-library/api：
 *   GET  /state    → 技能列表 + 分类 + 统计
 *   GET  /skill    → 单个技能的 SKILL.md 原文
 *   POST /meta     → 保存中文名、中文介绍、分类、收藏
 *   POST /generate → 用默认模型生成中文名/介绍/分类
 *   POST /reveal   → 在文件管理器中打开技能目录
 */
window.__ModuleLoader__.load({
  id: '@local/skill-library',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useMemo, useCallback, useRef } = React;
    const useLayoutEffect = React.useLayoutEffect || React.useEffect;

    const API = '/skill-library/api';
    const contentCache = new Map();

    const CATEGORY_COLORS = {
      plan: '#8a7fd0',
      build: '#4f9c89',
      debug: '#cc8b5c',
      design: '#5d8fca',
      docs: '#7aa15e',
      meta: '#9a8fa8',
      other: '#9aa0a6',
    };

    const CATEGORY_LABELS = {
      plan: '规划与评审',
      build: '实现与协作',
      debug: '调试与排障',
      design: '设计与前端',
      docs: '文档与办公',
      meta: '技能·插件·记忆',
      other: '未分类',
    };

    async function request(path, init) {
      const response = await fetch(`${API}${path}`, {
        ...init,
        headers: init && init.body ? { 'content-type': 'application/json' } : undefined,
      });
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new Error(`接口返回了非 JSON 内容（HTTP ${response.status}）`);
      }
      if (!response.ok || (payload && payload.error)) {
        throw new Error((payload && payload.error) || `请求失败（HTTP ${response.status}）`);
      }
      return payload;
    }

    function colorOf(category) {
      return CATEGORY_COLORS[category] || CATEGORY_COLORS.other;
    }

    function labelOf(category) {
      return CATEGORY_LABELS[category] || category;
    }

    function LibraryIcon(props) {
      const size = props && props.size ? props.size : 20;
      const active = Boolean(props && props.active);
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: active ? 1.9 : 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: { display: 'block' },
        },
        h('path', { key: 'a', d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H18a1 1 0 0 1 1 1v13.5' }),
        h('path', { key: 'b', d: 'M6.5 3A2.5 2.5 0 0 0 4 5.5v11A2.5 2.5 0 0 0 6.5 19H19' }),
        h('path', { key: 'c', d: 'M19 19v2H6.5A2.5 2.5 0 0 1 4 18.5' }),
        h('path', { key: 'd', d: 'M8.5 7h7M8.5 10.5h4.5' }),
      );
    }

    function Star(props) {
      const on = Boolean(props.on);
      return h(
        'span',
        {
          className: 'sllib-star',
          'data-on': on ? 'true' : 'false',
          title: on ? '取消收藏' : '收藏',
          role: 'button',
          'aria-label': on ? '取消收藏' : '收藏',
          onClick: (event) => {
            event.stopPropagation();
            props.onToggle();
          },
        },
        on ? '★' : '☆',
      );
    }

    function Chip(props) {
      return h(
        'span',
        { className: 'sllib-chip' },
        props.dot ? h('span', { className: 'sllib-dot', style: { background: props.dot } }) : null,
        props.children,
      );
    }

    function CategoryNav(props) {
      const { state, active, onSelect } = props;
      const counts = state.counts || {};
      const cats = state.categories || [];
      const total = state.stats ? state.stats.total : 0;
      const builtin = state.stats ? state.stats.builtin : 0;
      const item = (id, label, count, dot) =>
        h(
          'button',
          {
            key: id,
            className: 'sllib-nav-item',
            'data-active': active === id ? 'true' : 'false',
            onClick: () => onSelect(id),
          },
          dot ? h('span', { className: 'sllib-dot', style: { background: dot } }) : h('span', { className: 'sllib-dot sllib-dot-all' }),
          h('span', { className: 'sllib-nav-label' }, label),
          h('span', { className: 'sllib-nav-count' }, String(count)),
        );
      return h(
        'aside',
        { className: 'sllib-nav' },
        h('div', { className: 'sllib-nav-head' }, h('span', null, '分类'), h('span', null, `${total} 个`)),
        item('all', '全部技能', total, null),
        item('mine', '我的技能', counts.mine || 0, '#c48a4a'),
        h('div', { className: 'sllib-nav-div' }),
        cats.map((cat) => item(cat.id, cat.label || labelOf(cat.id), counts[cat.id] || 0, colorOf(cat.id))),
        h('div', { className: 'sllib-nav-div' }),
        h('div', { className: 'sllib-nav-head sllib-nav-head-sub' }, h('span', null, '来源'), h('span', null, '')),
        item('builtin', '内置技能', builtin, '#b9b2a8'),
      );
    }

    function SkillRow(props) {
      const { skill, active, showCategory, onSelect, onToggleFavorite } = props;
      const categoryLabel = showCategory ? labelOf(skill.category) : '';
      return h(
        'button',
        {
          className: 'sllib-row',
          'data-active': active ? 'true' : 'false',
          onClick: () => onSelect(skill.name),
          title: skill.description || skill.name,
        },
        h('span', { className: 'sllib-row-dot', style: { background: colorOf(skill.category) } }),
        h(
          'span',
          { className: 'sllib-row-main' },
          h(
            'span',
            { className: 'sllib-row-title' },
            h('span', { className: 'sllib-row-title-text' }, skill.titleZh || skill.name),
            skill.sourceLabel && skill.sourceLabel !== '个人' ? h('span', { className: 'sllib-tag' }, skill.sourceLabel) : null,
          ),
          h(
            'span',
            { className: 'sllib-row-desc' },
            skill.descZh || skill.description || '（暂无介绍，点击右侧生成）',
          ),
          h('span', { className: 'sllib-row-meta' }, categoryLabel ? `/${skill.name} · ${categoryLabel}` : `/${skill.name}`),
        ),
        h(Star, { on: skill.favorite, onToggle: () => onToggleFavorite(skill) }),
      );
    }

    function Detail(props) {
      const { skill, detail, busy, onSave, onGenerate, onReveal, onCopy, onToast } = props;
      const [editing, setEditing] = useState(null);
      const [draft, setDraft] = useState('');
      const [showContent, setShowContent] = useState(false);

      useEffect(() => {
        setEditing(null);
        setShowContent(false);
        setDraft('');
      }, [skill ? skill.name : null]);

      if (!skill) {
        return h(
          'section',
          { className: 'sllib-detail' },
          h(
            'div',
            { className: 'sllib-empty' },
            h('div', { className: 'sllib-empty-title' }, '选中一个技能查看详情'),
            h('div', { className: 'sllib-empty-desc' }, '左侧按工作阶段分类，中栏是技能列表。'),
          ),
        );
      }

      const startEdit = (field) => {
        setEditing(field);
        setDraft(field === 'titleZh' ? skill.titleZh : skill.descZh);
      };

      const commit = (field) => {
        const value = draft.trim();
        setEditing(null);
        if (!value || value === (field === 'titleZh' ? skill.titleZh : skill.descZh)) return;
        const patch = {};
        patch[field] = value;
        onSave(skill.name, patch);
      };

      const content = detail && detail.name === skill.name ? detail : null;

      return h(
        'section',
        { className: 'sllib-detail' },
        h(
          'div',
          { className: 'sllib-detail-inner' },
          h(
            'div',
            { className: 'sllib-detail-head' },
            h('div', { className: 'sllib-title-line' }, h('h1', null, skill.titleZh || skill.name), h(Star, { on: skill.favorite, onToggle: () => props.onToggleFavorite(skill) })),
            h('div', { className: 'sllib-detail-name' }, `/${skill.name}`),
          ),
          h(
            'div',
            { className: 'sllib-chips' },
            h(Chip, { dot: colorOf(skill.category) }, labelOf(skill.category)),
            h(Chip, null, skill.sourceLabel),
            h(Chip, null, skill.invocation && skill.invocation.userInvocable ? '可直接调用' : '仅模型调用'),
            skill.path ? h(Chip, null, '有本地文件') : null,
          ),
          h(
            'div',
            { className: 'sllib-section' },
            h('div', { className: 'sllib-section-label' }, '中文介绍'),
            editing === 'descZh'
              ? h(
                  'div',
                  { className: 'sllib-edit' },
                  h('textarea', {
                    className: 'sllib-textarea',
                    value: draft,
                    rows: 4,
                    autoFocus: true,
                    onChange: (event) => setDraft(event.target.value),
                    onKeyDown: (event) => {
                      if (event.key === 'Escape') setEditing(null);
                      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) commit('descZh');
                    },
                  }),
                  h(
                    'div',
                    { className: 'sllib-edit-actions' },
                    h('button', { className: 'sllib-btn', onClick: () => commit('descZh') }, '保存'),
                    h('button', { className: 'sllib-btn', onClick: () => setEditing(null) }, '取消'),
                  ),
                )
              : h(
                  'div',
                  { className: 'sllib-desc' + (skill.descZh ? '' : ' sllib-desc-missing') },
                  skill.descZh || '还没有中文介绍。可以让人工智能生成，也可以直接填写。',
                ),
            h(
              'div',
              { className: 'sllib-actions' },
              skill.descZh
                ? h('button', { className: 'sllib-btn', onClick: () => startEdit('descZh') }, '编辑介绍')
                : h('button', { className: 'sllib-btn', onClick: () => startEdit('descZh') }, '手动填写'),
              h(
                'button',
                { className: 'sllib-btn', disabled: Boolean(busy), onClick: () => onGenerate(skill.name) },
                busy === skill.name ? '生成中…' : skill.descZh ? 'AI 重写介绍' : 'AI 生成介绍',
              ),
            ),
          ),
          h(
            'div',
            { className: 'sllib-section' },
            h('div', { className: 'sllib-section-label' }, '原名与分类'),
            editing === 'titleZh'
              ? h(
                  'div',
                  { className: 'sllib-edit' },
                  h('input', {
                    className: 'sllib-input',
                    value: draft,
                    autoFocus: true,
                    onChange: (event) => setDraft(event.target.value),
                    onKeyDown: (event) => {
                      if (event.key === 'Escape') setEditing(null);
                      if (event.key === 'Enter') commit('titleZh');
                    },
                  }),
                  h(
                    'div',
                    { className: 'sllib-edit-actions' },
                    h('button', { className: 'sllib-btn', onClick: () => commit('titleZh') }, '保存'),
                    h('button', { className: 'sllib-btn', onClick: () => setEditing(null) }, '取消'),
                  ),
                )
              : h(
                  'div',
                  { className: 'sllib-inline' },
                  h('span', { className: 'sllib-inline-value' }, skill.titleZh || skill.name),
                  h('button', { className: 'sllib-link', onClick: () => startEdit('titleZh') }, '改中文名'),
                ),
            h(
              'div',
              { className: 'sllib-inline' },
              h('span', { className: 'sllib-inline-value sllib-inline-muted' }, '分类'),
              h(
                'select',
                {
                  className: 'sllib-select',
                  value: skill.category,
                  onChange: (event) => onSave(skill.name, { category: event.target.value }),
                },
                (props.categories || []).map((cat) => h('option', { key: cat.id, value: cat.id }, cat.label || labelOf(cat.id))),
              ),
            ),
          ),
          h(
            'div',
            { className: 'sllib-section' },
            h('div', { className: 'sllib-section-label' }, '英文原文'),
            h('div', { className: 'sllib-desc-en' }, skill.description || '（无）'),
            skill.whenToUse ? h('div', { className: 'sllib-desc-en sllib-desc-en-sub' }, `何时使用：${skill.whenToUse}`) : null,
          ),
          h(
            'div',
            { className: 'sllib-section' },
            h('div', { className: 'sllib-section-label' }, '元信息'),
            h(
              'dl',
              { className: 'sllib-meta' },
              h('dt', null, '来源'),
              h('dd', null, `${skill.sourceLabel}（${skill.source}）`),
              h('dt', null, '文件'),
              h('dd', { className: 'sllib-mono' }, skill.path || '未提供路径'),
              h('dt', null, '调用'),
              h(
                'dd',
                null,
                `${skill.invocation && skill.invocation.userInvocable ? '手动：/名称' : '不可手动调用'} · ${
                  skill.invocation && skill.invocation.modelInvocable ? '模型可自动调用' : '模型不可自动调用'
                }`,
              ),
            ),
          ),
          h(
            'div',
            { className: 'sllib-actions sllib-actions-main' },
            h(
              'button',
              { className: 'sllib-btn', 'data-primary': 'true', onClick: () => onCopy(skill.name) },
              '复制调用指令',
            ),
            h('button', { className: 'sllib-btn', onClick: () => onReveal(skill.name) }, '打开技能文件夹'),
            h(
              'button',
              {
                className: 'sllib-btn',
                onClick: () => {
                  setShowContent((value) => !value);
                  if (!showContent && content && content.error) onToast(content.error);
                },
              },
              showContent ? '收起 SKILL.md' : '展开 SKILL.md',
            ),
          ),
          showContent
            ? content
              ? content.loading
                ? h('div', { className: 'sllib-hint' }, '正在读取 SKILL.md…')
                : content.error
                  ? h('div', { className: 'sllib-hint sllib-hint-error' }, content.error)
                  : h('pre', { className: 'sllib-code' }, content.content || '（空）')
              : h('div', { className: 'sllib-hint' }, '正在读取 SKILL.md…')
            : null,
        ),
      );
    }

    let clientContext = null;
    let iconNode = null;
    const libOpen = { value: false };
    const libListeners = new Set();

    function setLibOpen(next) {
      if (libOpen.value === next) return;
      libOpen.value = next;
      libListeners.forEach((fn) => {
        try {
          fn(next);
        } catch (error) {
          // 单个订阅者出错不影响其他订阅者。
        }
      });
    }

    function useLibOpen() {
      const [open, setOpen] = useState(libOpen.value);
      useEffect(() => {
        const fn = (next) => setOpen(next);
        libListeners.add(fn);
        setOpen(libOpen.value);
        return () => libListeners.delete(fn);
      }, []);
      return open;
    }

    function LibraryIcon() {
      const activate = (event) => {
        if (event) {
          event.preventDefault();
          event.stopPropagation();
        }
        setLibOpen(!libOpen.value);
      };
      return h(
        'span',
        {
          ref: (node) => {
            iconNode = node;
          },
          role: 'button',
          tabIndex: 0,
          title: '技能库',
          className: 'sllib-rail-btn',
          onClick: activate,
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') activate(event);
          },
        },
        h(
          'svg',
          {
            width: '15',
            height: '15',
            viewBox: '0 0 16 16',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: '1.3',
            strokeLinecap: 'round',
          },
          h('path', { d: 'M6 2.5h5.2A1.3 1.3 0 0 1 12.5 3.8v8.4a1.3 1.3 0 0 1-1.3 1.3H6' }),
          h('path', { d: 'M2.7 4V2.7h2.5v10.6H2.7V4z' }),
          h('path', { d: 'M8.3 6h2.4M8.3 8.4h2.4' }),
        ),
      );
    }

    function layoutRef() {
      if (!clientContext) return null;
      try {
        const layout = typeof clientContext.get === 'function' ? clientContext.get('layout') : clientContext.layout;
        return layout && typeof layout.selectPanel === 'function' ? layout : null;
      } catch (error) {
        return null;
      }
    }

    function backToConversation() {
      const layout = layoutRef();
      if (!layout) return;
      try {
        layout.selectPanel('conversation');
      } catch (error) {
        // 主区已经切走时会被拒绝，忽略。
      }
    }

    function sidebarBox() {
      if (typeof document === 'undefined') return null;
      let node = iconNode;
      let box = null;
      while (node && node !== document.body && node !== document.documentElement) {
        const rect = node.getBoundingClientRect();
        if (rect.height > 260 && rect.width >= 200 && rect.width <= 620 && rect.left <= 6) {
          box = {
            left: Math.round(rect.left),
            top: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
        }
        node = node.parentElement;
      }
      return box;
    }

    function LibraryPanel() {
      const open = useLibOpen();
      const [box, setBox] = useState(null);

      useLayoutEffect(() => {
        if (!open) return;
        const next = sidebarBox();
        if (next) setBox(next);
      }, [open]);

      useEffect(() => {
        if (!open) return undefined;
        let alive = true;
        const sync = () => {
          if (!alive) return;
          const next = sidebarBox();
          if (next) setBox(next);
        };
        const timer = window.setInterval(sync, 400);
        window.addEventListener('resize', sync);
        return () => {
          alive = false;
          window.clearInterval(timer);
          window.removeEventListener('resize', sync);
        };
      }, [open]);

      useEffect(() => {
        if (!open) return undefined;
        const onKey = (event) => {
          if (event.key === 'Escape') setLibOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [open]);

      const style = box
        ? { left: box.left, top: box.top, width: box.width, height: box.height }
        : { left: 0, top: 0, width: 348, height: '100vh' };

      return h(
        'div',
        { className: 'sllib-panel-host' + (open ? '' : ' is-hidden') },
        h(
          'section',
          { className: 'sllib-panel' + (open ? '' : ' is-hidden'), style },
          h(SkillLibraryPage, { mode: 'pane', onClose: () => setLibOpen(false) }),
        ),
      );
    }

    function LibraryOpener() {
      useEffect(() => {
        setLibOpen(true);
        backToConversation();
      }, []);
      return h('div', { className: 'sllib-pane-blank' });
    }

    function SkillLibraryPage({ mode, onClose }) {
      const [state, setState] = useState(null);
      const [error, setError] = useState(null);
      const [loading, setLoading] = useState(true);
      const [active, setActive] = useState('all');
      const [query, setQuery] = useState('');
      const [selected, setSelected] = useState(null);
      const [detail, setDetail] = useState(null);
      const [busy, setBusy] = useState(null);
      const [progress, setProgress] = useState(null);
      const [toast, setToast] = useState(null);
      const toastTimer = useRef(null);

      const notify = useCallback((message) => {
        setToast(message);
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 2600);
      }, []);

      useEffect(() => () => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
      }, []);

      const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
          const data = await request('/state');
          setState(data);
          setSelected((current) => {
            if (current && data.skills.some((item) => item.name === current)) return current;
            const favorite = data.skills.find((item) => item.favorite);
            return (favorite || data.skills[0] || {}).name || null;
          });
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => {
        load();
      }, [load]);

      const skills = (state && state.skills) || [];
      const categories = (state && state.categories) || [];

      const patchSkill = useCallback((next) => {
        if (!next) return;
        setState((current) => {
          if (!current) return current;
          const skillsNext = current.skills.map((item) => (item.name === next.name ? next : item));
          const counts = {};
          for (const row of skillsNext) counts[row.category] = (counts[row.category] || 0) + 1;
          return {
            ...current,
            skills: skillsNext,
            counts,
            stats: {
              ...current.stats,
              missingZh: skillsNext.filter((row) => !row.hasZh).length,
              favorites: skillsNext.filter((row) => row.favorite).length,
            },
          };
        });
      }, []);

      const saveMeta = useCallback(
        async (name, patch) => {
          try {
            const result = await request('/meta', { method: 'POST', body: JSON.stringify({ name, patch }) });
            patchSkill(result.skill);
          } catch (cause) {
            notify(`保存失败：${cause.message}`);
          }
        },
        [notify, patchSkill],
      );

      const toggleFavorite = useCallback(
        (skill) => {
          patchSkill({ ...skill, favorite: !skill.favorite });
          request('/meta', { method: 'POST', body: JSON.stringify({ name: skill.name, patch: { favorite: !skill.favorite } }) })
            .then((result) => patchSkill(result.skill))
            .catch((cause) => {
              patchSkill(skill);
              notify(`收藏失败：${cause.message}`);
            });
        },
        [notify, patchSkill],
      );

      const generate = useCallback(
        async (name) => {
          setBusy(name);
          try {
            const result = await request('/generate', { method: 'POST', body: JSON.stringify({ name }) });
            patchSkill(result.skill);
            notify('中文介绍已更新');
          } catch (cause) {
            notify(`生成失败：${cause.message}`);
          } finally {
            setBusy(null);
          }
        },
        [notify, patchSkill],
      );

      const generateMissing = useCallback(async () => {
        const missing = skills.filter((item) => !item.hasZh).map((item) => item.name);
        if (!missing.length) {
          notify('所有技能都有中文介绍了');
          return;
        }
        for (let index = 0; index < missing.length; index += 1) {
          setProgress({ done: index, total: missing.length });
          setBusy(missing[index]);
          try {
            const result = await request('/generate', { method: 'POST', body: JSON.stringify({ name: missing[index] }) });
            patchSkill(result.skill);
          } catch (cause) {
            notify(`补全中断：${cause.message}`);
            break;
          }
        }
        setBusy(null);
        setProgress(null);
        notify('补全完成');
      }, [notify, patchSkill, skills]);

      const copyName = useCallback(
        (name) => {
          const command = `/${name}`;
          const fallback = () => {
            const area = document.createElement('textarea');
            area.value = command;
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            try {
              document.execCommand('copy');
            } catch {
              /* ignore */
            }
            area.remove();
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(command).then(() => notify(`已复制 ${command}`), fallback);
          } else {
            fallback();
            notify(`已复制 ${command}`);
          }
        },
        [notify],
      );

      const reveal = useCallback(
        async (name) => {
          try {
            await request('/reveal', { method: 'POST', body: JSON.stringify({ name }) });
          } catch (cause) {
            notify(`打开失败：${cause.message}`);
          }
        },
        [notify],
      );

      useEffect(() => {
        if (!selected) {
          setDetail(null);
          return undefined;
        }
        const cached = contentCache.get(selected);
        if (cached !== undefined) {
          setDetail({ name: selected, content: cached, loading: false });
          return undefined;
        }
        let alive = true;
        setDetail({ name: selected, loading: true });
        request(`/skill?name=${encodeURIComponent(selected)}`)
          .then((result) => {
            const text = result.content || '';
            contentCache.set(selected, text);
            if (alive) setDetail({ name: selected, content: text, loading: false });
          })
          .catch((cause) => {
            if (alive) setDetail({ name: selected, error: cause.message, loading: false });
          });
        return () => {
          alive = false;
        };
      }, [selected]);

      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return skills.filter((skill) => {
          if (active === 'builtin' && !skill.builtin) return false;
          if (active === 'mine' && !skill.personal) return false;
          if (active !== 'all' && active !== 'builtin' && active !== 'mine' && skill.category !== active) return false;
          if (!needle) return true;
          return `${skill.name} ${skill.titleZh} ${skill.descZh} ${skill.description}`.toLowerCase().includes(needle);
        });
      }, [active, query, skills]);

      const sections = useMemo(() => {
        const out = [];
        const favorites = filtered.filter((skill) => skill.favorite);
        if (active !== 'builtin' && favorites.length) out.push({ key: 'favorites', label: '收藏', items: favorites });
        if (active === 'all' || active === 'builtin') {
          const groups = categories
            .map((cat) => ({
              key: cat.id,
              label: cat.label || labelOf(cat.id),
              items: filtered.filter((skill) => skill.category === cat.id && !skill.favorite),
            }))
            .filter((group) => group.items.length);
          const known = new Set(categories.map((cat) => cat.id));
          const rest = filtered.filter((skill) => !known.has(skill.category) && !skill.favorite);
          if (rest.length) groups.push({ key: 'other', label: '未分类', items: rest });
          out.push(...groups);
        } else {
          out.push({
            key: active,
            label: active === 'mine' ? '我的技能' : labelOf(active),
            items: filtered.filter((skill) => !skill.favorite),
          });
        }
        return out.filter((section) => section.items.length);
      }, [active, categories, filtered]);

      const selectedSkill = skills.find((skill) => skill.name === selected) || null;

      const rootClass = 'sllib-root';

      if (loading && !state) {
        return h('div', { className: rootClass + (mode === 'pane' ? ' sllib-pane' : '') }, h('div', { className: 'sllib-loading' }, '正在读取技能…'));
      }

      if (error && !state) {
        return h(
          'div',
          { className: rootClass + (mode === 'pane' ? ' sllib-pane' : '') },
          h(
            'div',
            { className: 'sllib-empty' },
            h('div', { className: 'sllib-empty-title' }, '技能库没有加载出来'),
            h('div', { className: 'sllib-empty-desc' }, error),
            h('button', { className: 'sllib-btn', onClick: load }, '重试'),
          ),
        );
      }

      const missing = state && state.stats ? state.stats.missingZh : 0;
      const totals = state && state.counts ? state.counts : {};
      const totalSkills = skills.length;

      if (mode === 'pane') {
        const chips = [
          { id: 'all', label: '全部', count: totalSkills },
          { id: 'mine', label: '我的', count: totals.mine || 0 },
          ...categories.map((cat) => ({ id: cat.id, label: cat.label || labelOf(cat.id), count: totals[cat.id] || 0 })),
          { id: 'builtin', label: '内置', count: totals.builtin || 0 },
        ];
        return h(
          'div',
          { className: rootClass + ' sllib-pane' },
          h(
            'div',
            { className: 'sllib-pane-head' },
            h('span', { className: 'sllib-pane-title' }, '技能库'),
            h('span', { className: 'sllib-pane-count' }, `${filtered.length} / ${totalSkills}`),
            h('button', { type: 'button', className: 'sllib-link', onClick: load, disabled: loading }, loading ? '刷新中…' : '重新扫描'),
            onClose
              ? h('button', { type: 'button', className: 'sllib-panel-close', title: '收起技能库', onClick: onClose }, '×')
              : null,
          ),
          h(
            'div',
            { className: 'sllib-pane-chips' },
            chips.map((chip) =>
              h(
                'button',
                {
                  key: chip.id,
                  type: 'button',
                  className: 'sllib-pane-chip' + (active === chip.id ? ' is-active' : ''),
                  onClick: () => setActive(chip.id),
                },
                chip.label,
                h('span', { className: 'sllib-pane-chip-count' }, String(chip.count)),
              ),
            ),
          ),
          h('input', {
            className: 'sllib-search',
            placeholder: '搜索名称或介绍…',
            value: query,
            onChange: (event) => setQuery(event.target.value),
          }),
          h(
            'div',
            { className: 'sllib-pane-body' },
            selected
              ? h(
                  'div',
                  { className: 'sllib-pane-detail' },
                  h('button', { type: 'button', className: 'sllib-btn sllib-pane-back', onClick: () => setSelected(null) }, '← 返回列表'),
                  h(Detail, {
                    skill: selectedSkill,
                    detail,
                    busy,
                    categories,
                    onSave: saveMeta,
                    onGenerate: generate,
                    onReveal: reveal,
                    onCopy: copyName,
                    onToggleFavorite: toggleFavorite,
                    onToast: notify,
                  }),
                )
              : h(
                  'div',
                  { className: 'sllib-pane-list' },
                  missing > 0
                    ? h(
                        'button',
                        { className: 'sllib-btn sllib-btn-wide', disabled: Boolean(busy || progress), onClick: generateMissing },
                        progress ? `补全中 ${progress.done}/${progress.total}…` : `补全 ${missing} 个中文介绍`,
                      )
                    : null,
                  sections.length === 0
                    ? h('div', { className: 'sllib-hint' }, query ? '没有匹配的技能' : '这里还没有技能')
                    : sections.map((section) =>
                        h(
                          'div',
                          { key: section.key, className: 'sllib-group' },
                          h('div', { className: 'sllib-group-label' }, `${section.label} · ${section.items.length}`),
                          section.items.map((skill) =>
                            h(SkillRow, {
                              key: skill.name,
                              skill,
                              active: skill.name === selected,
                              showCategory: active === 'mine',
                              onSelect: setSelected,
                              onToggleFavorite: toggleFavorite,
                            }),
                          ),
                        ),
                      ),
                ),
          ),
          toast ? h('div', { className: 'sllib-toast' }, toast) : null,
        );
      }

      return h(
        'div',
        { className: rootClass },
        h(
          'div',
          { className: 'sllib-cols' },
          h(CategoryNav, { state: state || { counts: {}, categories: [], stats: {} }, active, onSelect: (id) => setActive(id) }),
        h(
          'section',
          { className: 'sllib-list' },
          h(
            'div',
            { className: 'sllib-list-head' },
            h(
              'div',
              { className: 'sllib-list-title' },
              h('strong', null, active === 'all' ? '全部技能' : active === 'builtin' ? '内置技能' : labelOf(active)),
              h('span', { className: 'sllib-list-count' }, String(filtered.length)),
            ),
            h('input', {
              className: 'sllib-search',
              placeholder: '搜索名称或介绍…',
              value: query,
              onChange: (event) => setQuery(event.target.value),
            }),
            missing > 0
              ? h(
                  'button',
                  { className: 'sllib-btn sllib-btn-wide', disabled: Boolean(busy || progress), onClick: generateMissing },
                  progress ? `补全中 ${progress.done}/${progress.total}…` : `补全 ${missing} 个中文介绍`,
                )
              : null,
            h('button', { className: 'sllib-btn sllib-btn-wide', onClick: load, disabled: loading }, loading ? '刷新中…' : '重新扫描技能'),
          ),
          h(
            'div',
            { className: 'sllib-list-body' },
            sections.length === 0
              ? h('div', { className: 'sllib-hint' }, query ? '没有匹配的技能' : '这里还没有技能')
              : sections.map((section) =>
                  h(
                    'div',
                    { key: section.key, className: 'sllib-group' },
                    h('div', { className: 'sllib-group-label' }, `${section.label} · ${section.items.length}`),
                    section.items.map((skill) =>
                      h(SkillRow, {
                        key: skill.name,
                        skill,
                        active: skill.name === selected,
                        showCategory: active === 'mine',
                        onSelect: setSelected,
                        onToggleFavorite: toggleFavorite,
                      }),
                    ),
                  ),
                ),
          ),
        ),
        h(Detail, {
          skill: selectedSkill,
          detail,
          busy,
          categories,
          onSave: saveMeta,
          onGenerate: generate,
          onReveal: reveal,
          onCopy: copyName,
          onToggleFavorite: toggleFavorite,
          onToast: notify,
        }),
        ),
        toast ? h('div', { className: 'sllib-toast' }, toast) : null,
      );
    }

    const CSS = `
.sllib-root{position:relative;display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;-webkit-font-smoothing:antialiased}
.sllib-cols{display:flex;flex:1;min-height:0}
.sllib-nav{flex:0 0 206px;display:flex;flex-direction:column;gap:2px;padding:18px 10px 14px;border-right:1px solid var(--dsw-alias-border-l1);overflow-y:auto}
.sllib-nav-head{display:flex;align-items:center;justify-content:space-between;padding:0 8px 8px;font-size:11px;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary)}
.sllib-nav-head-sub{padding-top:6px}
.sllib-nav-item{display:flex;align-items:center;gap:8px;width:100%;height:30px;padding:0 8px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;cursor:pointer;text-align:left;transition:background .12s ease,color .12s ease}
.sllib-nav-item:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);color:var(--dsw-alias-label-primary)}
.sllib-nav-item[data-active=true]{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-primary);font-weight:500}
.sllib-nav-label{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sllib-nav-count{font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.sllib-nav-div{height:1px;margin:10px 8px 4px;background:var(--dsw-alias-border-l1)}
.sllib-dot{width:6px;height:6px;border-radius:50%;flex:none;display:inline-block}
.sllib-dot-all{background:color-mix(in srgb,var(--dsw-alias-label-primary) 35%,transparent)}
.sllib-list{flex:0 0 332px;display:flex;flex-direction:column;min-height:0;border-right:1px solid var(--dsw-alias-border-l1)}
.sllib-list-head{display:flex;flex-direction:column;gap:8px;padding:16px 14px 10px}
.sllib-list-title{display:flex;align-items:baseline;justify-content:space-between;font-size:14px}
.sllib-list-count{font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.sllib-search{height:30px;padding:0 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;font-size:12.5px;outline:none}
.sllib-search:focus{border-color:var(--dsw-alias-border-l2)}
.sllib-list-body{flex:1;min-height:0;overflow-y:auto;padding:2px 8px 20px}
.sllib-group{margin-bottom:6px}
.sllib-group-label{padding:12px 8px 6px;font-size:11px;letter-spacing:.05em;color:var(--dsw-alias-label-tertiary)}
.sllib-row{display:flex;gap:9px;align-items:flex-start;width:100%;padding:8px 9px;margin-bottom:2px;border:1px solid transparent;border-radius:9px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background .12s ease,border-color .12s ease}
.sllib-row:hover{background:var(--dsw-alias-bg-layer-1)}
.sllib-row[data-active=true]{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l2)}
.sllib-row-dot{width:5px;height:5px;border-radius:50%;margin-top:7px;flex:none;opacity:.85}
.sllib-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.sllib-row-title{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:500}
.sllib-row-title-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sllib-tag{flex:none;font-size:9.5px;font-weight:400;line-height:1;padding:2px 5px;border-radius:4px;color:var(--dsw-alias-label-tertiary);border:1px solid var(--dsw-alias-border-l1)}
.sllib-row-desc{font-size:11.5px;line-height:1.45;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sllib-row-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.sllib-star{flex:none;width:20px;height:20px;line-height:20px;text-align:center;border-radius:5px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font-size:13px}
.sllib-star:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}
.sllib-star[data-on=true]{color:var(--dsw-alias-state-warn-primary)}
.sllib-detail{flex:1;min-width:0;min-height:0;overflow-y:auto;padding:26px 30px 48px}
.sllib-detail-inner{max-width:720px;display:flex;flex-direction:column;gap:18px}
.sllib-detail-head{display:flex;flex-direction:column;gap:4px}
.sllib-title-line{display:flex;align-items:center;gap:8px}
.sllib-title-line h1{margin:0;font-size:19px;font-weight:600;letter-spacing:.01em}
.sllib-detail-name{font-size:11.5px;color:var(--dsw-alias-label-tertiary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.sllib-chips{display:flex;flex-wrap:wrap;gap:6px}
.sllib-chip{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.sllib-section{display:flex;flex-direction:column;gap:8px}
.sllib-section-label{font-size:11px;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary)}
.sllib-desc{font-size:13.5px;line-height:1.75;white-space:pre-wrap}
.sllib-desc-missing{color:var(--dsw-alias-label-tertiary)}
.sllib-desc-en{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary)}
.sllib-desc-en-sub{margin-top:2px;color:var(--dsw-alias-label-tertiary)}
.sllib-inline{display:flex;align-items:center;gap:8px;font-size:12.5px}
.sllib-inline-value{color:var(--dsw-alias-label-primary)}
.sllib-inline-muted{color:var(--dsw-alias-label-tertiary)}
.sllib-link{border:0;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:11.5px;cursor:pointer;padding:0}
.sllib-link:hover{text-decoration:underline}
.sllib-select{height:26px;padding:0 6px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;font-size:12px;outline:none}
.sllib-meta{display:grid;grid-template-columns:72px 1fr;gap:6px 12px;margin:0;font-size:12px}
.sllib-meta dt{color:var(--dsw-alias-label-tertiary)}
.sllib-meta dd{margin:0;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;word-break:normal}
.sllib-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px}
.sllib-actions{display:flex;flex-wrap:wrap;gap:8px}
.sllib-actions-main{margin-top:2px}
.sllib-btn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:7px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer;transition:background .12s ease,border-color .12s ease}
.sllib-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.sllib-btn:disabled{opacity:.55;cursor:default}
.sllib-btn[data-primary=true]{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-weight:500}
.sllib-btn-wide{width:100%;justify-content:center}
.sllib-code{margin:0;padding:12px 14px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);font-size:11.5px;line-height:1.6;max-height:380px;overflow:auto;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.sllib-input,.sllib-textarea{width:100%;box-sizing:border-box;padding:7px 9px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;font-size:12.5px;outline:none;resize:vertical}
.sllib-textarea{line-height:1.6}
.sllib-edit{display:flex;flex-direction:column;gap:8px}
.sllib-edit-actions{display:flex;gap:8px}
.sllib-hint{padding:6px 0;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.sllib-hint-error{color:var(--dsw-alias-state-error-primary)}
.sllib-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:40px;text-align:center}
.sllib-empty-title{font-size:14px;font-weight:500}
.sllib-empty-desc{font-size:12px;color:var(--dsw-alias-label-tertiary);max-width:320px;line-height:1.6}
.sllib-loading{flex:1;display:flex;align-items:center;justify-content:center;font-size:12.5px;color:var(--dsw-alias-label-tertiary)}
.sllib-toast{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);padding:7px 14px;border-radius:999px;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l1);box-shadow:0 6px 20px rgba(0,0,0,.14);font-size:12px;color:var(--dsw-alias-label-primary);white-space:nowrap}
.sllib-pane-blank{height:100%;background:var(--dsw-alias-bg-base)}
.sllib-panel-host{position:fixed;inset:0;z-index:60;pointer-events:none}
.sllib-panel{position:fixed;pointer-events:auto;display:flex;flex-direction:column;overflow:hidden;background:color-mix(in srgb,var(--dsw-alias-bg-overlay) 90%,transparent);backdrop-filter:blur(22px) saturate(1.15);border-right:1px solid var(--dsw-alias-border-l1);box-shadow:16px 0 40px rgba(0,0,0,.26);animation:sllib-panel-in .16s ease-out}
html[data-theme="light"] .sllib-panel{box-shadow:16px 0 34px rgba(20,24,40,.14)}
.sllib-panel-close{width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:16px;line-height:1;cursor:pointer}
.sllib-panel-close:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-primary)}
.sllib-panel-host.is-hidden,.sllib-panel.is-hidden{display:none}
.sllib-rail-btn{display:inline-flex;align-items:center;justify-content:center;cursor:pointer;border-radius:6px;padding:1px;opacity:.9}
.sllib-rail-btn:hover{opacity:1}
@keyframes sllib-panel-in{from{opacity:.4}to{opacity:1}}
.sllib-pane{background:transparent}
.sllib-pane-head{display:flex;align-items:center;gap:8px;padding:14px 14px 8px}
.sllib-pane-title{font-size:13px;font-weight:600;letter-spacing:.02em}
.sllib-pane-count{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.sllib-pane-chips{display:flex;flex-wrap:wrap;gap:5px;padding:2px 14px 10px}
.sllib-pane-chip{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;cursor:pointer;transition:background .12s ease,color .12s ease,border-color .12s ease}
.sllib-pane-chip:hover{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.sllib-pane-chip.is-active{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 40%,transparent);color:var(--dsw-alias-label-primary)}
.sllib-pane-chip-count{font-size:10px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.sllib-pane .sllib-search{margin:0 14px 10px;width:calc(100% - 28px);box-sizing:border-box}
.sllib-pane-body{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.sllib-pane-list{flex:1;min-height:0;overflow-y:auto;padding:0 10px 24px}
.sllib-pane-list .sllib-btn-wide{margin:0 4px 8px}
.sllib-pane-detail{flex:1;min-height:0;overflow-y:auto;padding:0 16px 32px}
.sllib-pane-detail .sllib-detail{padding:0}
.sllib-pane-back{align-self:flex-start;margin:2px 0 10px}
`;

    return {
      inject: ['slots'],
      apply(ctx) {
        clientContext = ctx;
        ctx.effect(() => {
          const style = document.createElement('style');
          style.setAttribute('data-plugin', '@local/skill-library');
          style.textContent = CSS;
          document.head.appendChild(style);
          return () => style.remove();
        });

        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'skill-library',
              order: 20,
              label: '技能库',
            },
            LibraryIcon,
          ),
        );

        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'skill-library',
            },
            LibraryOpener,
          ),
        );

        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'skill-library-panel',
              order: 20,
            },
            () => h(LibraryPanel),
          ),
        );
      },
    };
  },
});
