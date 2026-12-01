import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { ActivityFeedItem, BrowserState, ComputerState, ComputerView, RunDetail, RunEventView, RunSummary, SessionView, TaskArtifact } from '../shared/types.ts';
import type { ProactiveMode, ProactiveOccurrenceView, ProactiveRuleView } from '../shared/proactive.ts';
import type { AgentMemoryView, AgentProjectView } from '../shared/projects.ts';
import type { GitHubDeliveryView, GitHubSourceMode, GitHubSourceView } from '../shared/github.ts';
import { noVncWebSocketPath } from '../shared/no-vnc-path.ts';
import { getRunStatusPresentation } from '../shared/run-status-presentation.ts';
import { MarkdownContent } from './markdown-content.tsx';
import './style.css';

type View = 'chat' | 'activity' | 'computer' | 'proactive' | 'projects' | 'github';

function appPath(path: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
  return base + path.replace(/^\/+/, '');
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url.startsWith('/') ? appPath(url) : url, { ...init, credentials: 'same-origin', headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers } });
  const value = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(value.error || '请求失败，请稍后重试');
  return value;
}

function statusLabel(status: RunSummary['status']): string {
  const values: Record<RunSummary['status'], string> = {
    queued: '排队中', working: '工作中', waiting_for_user: '等待你', done: '已完成', failed: '失败', stopped: '已停止',
  };
  return values[status];
}

function timeLabel(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
}

function traceTimeLabel(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date);
}

function durationLabel(value: unknown): string {
  const milliseconds = Number(value);
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return '';
  return milliseconds < 1000 ? `${Math.round(milliseconds)} ms` : `${(milliseconds / 1000).toFixed(1)} s`;
}

function sizeLabel(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function traceDetails(details: unknown) {
  if (!details || typeof details !== 'object') return null;
  return <details className="trace-details"><summary>结构化详情</summary><pre>{JSON.stringify(details, null, 2)}</pre></details>;
}

function RunGlyph() {
  return <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>;
}

function Login({ onLogin }: { onLogin: (username: string, password: string) => Promise<void> }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { await onLogin(username, password); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '登录失败'); }
    finally { setBusy(false); }
  }
  return <main className="login-page">
    <section className="login-card" aria-label="登录 Coke Super Agent">
      <RunGlyph />
      <p className="eyebrow">YOUR PERSONAL AGENT</p>
      <h1>让 Agent 帮你完成工作</h1>
      <p className="login-copy">登录后继续查看任务、活动和个人云电脑。</p>
      <form onSubmit={event => void submit(event)}>
        <label>用户名<input autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required /></label>
        <label>密码<input autoComplete="current-password" type="password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button login-button" disabled={busy}>{busy ? '正在登录…' : '登录'}</button>
      </form>
      <p className="local-note">本地测试环境提供 Alice 与 Bob 两个独立租户账号。</p>
    </section>
  </main>;
}

function App() {
  const [session, setSession] = useState<SessionView | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [tasks, setTasks] = useState<RunSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [artifacts, setArtifacts] = useState<TaskArtifact[]>([]);
  const [artifactsLoading, setArtifactsLoading] = useState(false);
  const [artifactsError, setArtifactsError] = useState('');
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [view, setView] = useState<View>('chat');
  const [profileMenuAnchor, setProfileMenuAnchor] = useState<'sidebar' | 'topbar' | null>(null);
  const profileMenuOpen = profileMenuAnchor !== null;
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [debugMode, setDebugMode] = useState(() => localStorage.getItem('csa-debug-mode') === 'true');

  function toggleDebugMode() {
    setDebugMode(current => {
      const next = !current;
      localStorage.setItem('csa-debug-mode', String(next));
      return next;
    });
  }

  async function loadTasks(selectFirstIfEmpty = false) {
    const result = await api<{ tasks: RunSummary[] }>('/api/tasks');
    setTasks(result.tasks);
    setSelectedId(current => {
      if (current && result.tasks.some(task => task.id === current)) return current;
      if (current) return result.tasks[0]?.id || null;
      return selectFirstIfEmpty ? result.tasks[0]?.id || null : null;
    });
  }

  async function openTask(id: string) {
    setView('chat');
    try {
      await loadTasks();
      setSelectedId(id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '任务列表读取失败');
    }
  }

  useEffect(() => {
    let active = true;
    void api<{ session: SessionView }>('/api/auth/session').then(async result => {
      if (!active) return;
      setSession(result.session);
      try { await loadTasks(true); } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : '任务列表读取失败'); }
    }).catch(() => { if (active) setSession(null); }).finally(() => { if (active) setAuthChecked(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!session || !selectedId) { setDetail(null); return; }
    let active = true;
    const refresh = () => api<{ task: RunDetail }>('/api/tasks/' + encodeURIComponent(selectedId)).then(result => { if (active) setDetail(result.task); }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '任务读取失败'); });
    void refresh();
    const source = new EventSource(appPath('/api/tasks/' + encodeURIComponent(selectedId) + '/events'));
    source.addEventListener('run_event', event => {
      const data = event as MessageEvent<string>;
      try {
        const next = JSON.parse(data.data) as RunEventView;
        setDetail(current => current ? { ...current, events: current.events.some(item => item.id === next.id) ? current.events : [...current.events, next] } : current);
        void loadTasks();
      } catch { setError('收到的任务事件无法读取'); }
    });
    source.addEventListener('stream_error', () => { source.close(); });
    return () => { active = false; source.close(); };
  }, [session?.tenant.id, selectedId]);

  const selected = useMemo(() => tasks.find(task => task.id === selectedId) || null, [tasks, selectedId]);
  const selectedDetail = selected && detail?.id === selected.id ? detail : null;
  const runStatusPresentation = selected ? getRunStatusPresentation(selected.status, selectedDetail) : null;

  useEffect(() => {
    if (!session || !selectedId) { setArtifacts([]); setArtifactsError(''); setArtifactsLoading(false); return; }
    let active = true;
    setArtifacts([]);
    setArtifactsError('');
    setPreviewPath(null);
    setArtifactsLoading(true);
    void api<{ artifacts: TaskArtifact[] }>('/api/tasks/' + encodeURIComponent(selectedId) + '/artifacts')
      .then(result => { if (active) setArtifacts(result.artifacts); })
      .catch(reason => { if (active) setArtifactsError(reason instanceof Error ? reason.message : '任务文件读取失败'); })
      .finally(() => { if (active) setArtifactsLoading(false); });
    return () => { active = false; };
  }, [session?.tenant.id, selectedId, selected?.status]);

  async function signIn(username: string, password: string) {
    const result = await api<{ session: SessionView }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
    setSession(result.session); setError('');
    const list = await api<{ tasks: RunSummary[] }>('/api/tasks');
    setTasks(list.tasks); setSelectedId(list.tasks[0]?.id || null);
  }

  async function signOut() {
    try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); }
    finally { setSession(null); setTasks([]); setSelectedId(null); setDetail(null); setArtifacts([]); setArtifactsError(''); setPreviewPath(null); setView('chat'); }
  }

  async function createTask(event?: FormEvent) {
    event?.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const canContinue = selected && ['done', 'waiting_for_user', 'failed'].includes(selected.status);
      const endpoint = canContinue ? '/api/tasks/' + encodeURIComponent(selected.id) + '/reply' : '/api/tasks';
      const result = await api<{ task: RunSummary }>(endpoint, { method: 'POST', body: JSON.stringify({ prompt: draft.trim() }) });
      setDraft(''); setView('chat');
      setTasks(current => [result.task, ...current.filter(task => task.id !== result.task.id)]);
      setSelectedId(result.task.id);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '任务暂时无法创建'); }
    finally { setBusy(false); }
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault(); void createTask();
    }
  }

  if (!authChecked) return <main className="loading-page"><RunGlyph /><span>正在连接你的工作区…</span></main>;
  if (!session) return <Login onLogin={signIn} />;

  return <div className="app-shell">
    <aside className="icon-rail" aria-label="主导航">
      <button className="rail-button" aria-label="新任务" title="新任务" onClick={() => { setSelectedId(null); setDetail(null); setView('chat'); setDraft(''); setProfileMenuAnchor(null); }}>＋</button>
      <button className={'rail-button' + (view === 'chat' ? ' selected' : '')} aria-label="任务" title="任务" onClick={() => { setView('chat'); setProfileMenuAnchor(null); }}>◌</button>
      <button className={'rail-button' + (view === 'activity' ? ' selected' : '')} aria-label="活动" title="活动" onClick={() => { setView('activity'); setProfileMenuAnchor(null); }}>◷</button>
      <button className={'rail-button' + (view === 'proactive' ? ' selected' : '')} aria-label="主动规则" title="主动规则" onClick={() => { setView('proactive'); setProfileMenuAnchor(null); }}>✳</button>
      <button className={'rail-button' + (view === 'computer' ? ' selected' : '')} aria-label="云电脑" title="云电脑" onClick={() => { setView('computer'); setProfileMenuAnchor(null); }}>▣</button>
      <span className="rail-spacer" />
    </aside>
    <aside className="sidebar">
      <div className="sidebar-brand"><RunGlyph /><span>Coke Super Agent</span></div>
      <button className="new-task-button" onClick={() => { setSelectedId(null); setDetail(null); setView('chat'); setDraft(''); setProfileMenuAnchor(null); }}><span aria-hidden="true">＋</span> 新任务</button>
      <div className="side-section-label recent-heading">最近任务 <span>{tasks.length}</span></div>
      <div className="task-list" aria-label="最近任务">
        {tasks.length === 0 && <p className="sidebar-empty">你的任务会显示在这里</p>}
        {tasks.map(task => <button key={task.id} className={'task-nav-item' + (selectedId === task.id ? ' selected' : '')} onClick={() => { setSelectedId(task.id); setView('chat'); setProfileMenuAnchor(null); }}>
          <span className={'task-dot ' + task.status} /><span className="task-nav-copy"><strong>{task.title}</strong><small>{task.projectName ? `${task.projectName} · ` : ''}{timeLabel(task.updatedAt)}</small></span>
        </button>)}
      </div>
      <div className="account-card">
        <button className="account-menu-button" aria-label="账户与项目记忆" aria-haspopup="menu" aria-expanded={profileMenuAnchor === 'sidebar'} onClick={() => setProfileMenuAnchor(value => value === 'sidebar' ? null : 'sidebar')}>
          <span className="account-avatar">{session.user.displayName.slice(0, 1).toUpperCase()}</span>
          <span className="account-copy"><strong>{session.user.displayName}</strong><small>{session.tenant.displayName}</small></span>
          <span className="account-chevron" aria-hidden="true">⌄</span>
        </button>
      </div>
    </aside>
    {profileMenuOpen && <div className={'profile-menu' + (profileMenuAnchor === 'topbar' ? ' profile-menu-topbar' : '')} role="menu" aria-label="账户菜单">
      <div className="profile-menu-heading"><strong>{session.user.displayName}</strong><small>{session.tenant.displayName}</small></div>
      <button role="menuitem" onClick={() => { setView('projects'); setProfileMenuAnchor(null); }}>⌂ <span>项目与记忆</span></button>
      <button role="menuitem" onClick={() => { setView('github'); setProfileMenuAnchor(null); }}>⑂ <span>来源与集成</span></button>
      <button role="menuitem" onClick={() => { setProfileMenuAnchor(null); void signOut(); }}>↗ <span>退出登录</span></button>
    </div>}

    <main className="main-panel">
      <header className="topbar">
        <div className="mobile-brand"><RunGlyph /><span>Coke Super Agent</span></div>
        <div className="topbar-title">{view === 'chat' ? (selected?.title || '你的个人 Agent') : view === 'activity' ? '活动' : view === 'proactive' ? '主动规则' : view === 'projects' ? '项目与记忆' : view === 'github' ? '来源与集成' : '云电脑'}</div>
        <div className="topbar-right"><button className="topbar-avatar" aria-label="账户与项目记忆" aria-haspopup="menu" aria-expanded={profileMenuAnchor === 'topbar'} onClick={() => setProfileMenuAnchor(value => value === 'topbar' ? null : 'topbar')}>{session.user.displayName.slice(0, 1).toUpperCase()}</button></div>
      </header>

      {error && <div className="global-error" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="关闭">×</button></div>}

      {view === 'computer' ? <ComputerPanel tenant={session.tenant.displayName} /> : view === 'activity' ? <ActivityPanel tenantId={session.tenant.id} tasks={tasks} selected={selected} debugMode={debugMode} onToggleDebug={toggleDebugMode} onOpenTask={id => void openTask(id)} /> : view === 'proactive' ? <ProactivePanel onOpenTask={id => void openTask(id)} /> : view === 'projects' ? <ProjectsPanel /> : view === 'github' ? <GitHubSourcesPanel onOpenTask={id => void openTask(id)} onBack={() => setView('proactive')} /> : <div className="chat-layout">
        <section className="chat-view">
        <div className="chat-scroll">
          {!selected ? <div className="welcome-state">
            <div className="welcome-orbit"><RunGlyph /></div>
            <p className="eyebrow">A PERSONAL AGENT FOR YOUR WORK</p>
            <h1>你好，{session.user.displayName}</h1>
            <p className="welcome-copy">告诉我你想完成什么。我会在你的个人工作区里继续处理。</p>
            <div className="suggestions"><button onClick={() => setDraft('帮我研究一个主题，并整理成简明报告。')}>研究一个主题 <span>↗</span></button><button onClick={() => setDraft('打开云电脑，帮我整理一个工作文件。')}>使用云电脑 <span>↗</span></button><button onClick={() => setDraft('写一个 Python 脚本并运行，生成结果文件。')}>运行代码 <span>↗</span></button></div>
          </div> : <div className="conversation" aria-live="polite">
            <div className="message user-message"><div className="message-avatar">{session.user.displayName.slice(0, 1).toUpperCase()}</div><div className="message-copy"><div className="message-meta"><strong>{session.user.displayName}</strong><time>{timeLabel(selected.createdAt)}</time></div><p>{detail?.prompt || selected.prompt}</p></div></div>
            <div className={'run-status-card ' + (runStatusPresentation?.tone || 'info')} role={runStatusPresentation?.tone === 'danger' ? 'alert' : 'status'}><span className={'run-status-icon ' + selected.status}>{selected.status === 'queued' ? '◷' : selected.status === 'done' ? '✓' : '•'}</span><div className="run-status-copy"><strong>{statusLabel(selected.status)}{selected.projectName && <span className="project-chip">{selected.projectName}</span>}</strong><p>{runStatusPresentation?.message || '任务状态正在加载。'}</p>{debugMode && <code className="run-correlation">Run ID · {selected.id}</code>}</div><DebugToggle enabled={debugMode} onToggle={toggleDebugMode} />
            </div>
            {(() => {
              const events = detail?.events || [];
              const failure = [...events].reverse().find(item => item.type === 'failed');
              const traceFailure = [...events].reverse().find(item => item.type === 'debug' && item.payload.level === 'error');
              const showFailure = selected.status === 'failed' || Boolean(traceFailure);
              if (!showFailure) return null;
              const bestMessage = String(traceFailure?.payload.message || failure?.payload.message || 'Agent 在未能确认最终结果前退出。');
              return <div className="run-failure" role="alert"><span>!</span><div><strong>{selected.status === 'failed' ? '任务失败' : '执行链路报错'}</strong><p>{bestMessage}</p>{traceFailure && <small>#{traceFailure.sequence} · {String(traceFailure.payload.component || 'runtime')} · {String(traceFailure.payload.stage || 'unknown-stage')}</small>}</div></div>;
            })()}
            {(detail?.events || []).filter(item => debugMode || item.type !== 'debug').map(item => {
              const isTrace = item.type === 'debug';
              const isDebug = isTrace || (debugMode && typeof item.payload.component === 'string' && typeof item.payload.stage === 'string');
              const level = isDebug ? String(item.payload.level || (item.type === 'failed' ? 'error' : item.type === 'waiting_for_user' ? 'warning' : 'info')) : '';
              const details = isDebug ? item.payload.details : undefined;
              const duration = isDebug ? durationLabel(item.payload.durationMs) : '';
              return <div className={'event-line' + (isDebug ? ` debug ${level}` : '')} key={item.id}><span className="event-marker" /><div><time>{isDebug ? traceTimeLabel(item.createdAt) : timeLabel(item.createdAt)}{isDebug && <span>#{item.sequence} · {String(item.payload.component || 'runtime')} · {String(item.payload.stage || 'event')}{duration ? ` · ${duration}` : ''}</span>}</time><MarkdownContent className="event-markdown">{String(item.payload.message || item.type)}</MarkdownContent>{isDebug && traceDetails(details)}</div></div>;
            })}
            {(artifacts.length > 0 || artifactsLoading || artifactsError) && <section className="artifact-list" aria-label="任务文件与产物">
              <div className="artifact-heading"><strong>文件与产物</strong>{artifactsLoading && <span>正在读取…</span>}</div>
              {artifactsError && <p className="artifact-error">{artifactsError}</p>}
              {artifacts.map(artifact => {
                const baseUrl = appPath('/api/tasks/' + encodeURIComponent(selected.id) + '/artifacts/download?path=' + encodeURIComponent(artifact.path));
                const isPreviewed = previewPath === artifact.path;
                const glyph = artifact.mediaType.startsWith('image/') ? '▧' : artifact.mediaType === 'text/html' ? '◉' : '▤';
                return <article className="artifact-card" key={artifact.path}>
                  <span className="artifact-icon" aria-hidden="true">{glyph}</span>
                  <span className="artifact-copy"><strong title={artifact.path}>{artifact.name}</strong><small>{sizeLabel(artifact.sizeBytes)}{artifact.previewable ? ' · 可预览' : ''}</small></span>
                  {artifact.previewable && <button className="artifact-action" type="button" aria-expanded={isPreviewed} onClick={() => setPreviewPath(isPreviewed ? null : artifact.path)}>{isPreviewed ? '收起预览' : '预览'}</button>}
                  <a className="artifact-action" href={baseUrl} download={artifact.name}>下载</a>
                  {isPreviewed && <iframe className="artifact-preview" title={`预览 ${artifact.name}`} src={baseUrl + '&mode=preview'} sandbox="allow-scripts" referrerPolicy="no-referrer" />}
                </article>;
              })}
            </section>}
          </div>}
        </div>
        <form className="composer" onSubmit={event => void createTask(event)}>
          <textarea aria-label="给 Coke Super Agent 发送消息" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={onComposerKeyDown} placeholder="描述你想完成的任务…" rows={2} maxLength={10000} />
          <div className="composer-bottom"><span>Enter 发送 · Shift + Enter 换行</span><button className="send-button" disabled={busy || !draft.trim()} aria-label="发送任务">{busy ? '…' : '↑'}</button></div>
        </form>
        </section>
        {selected && <TaskContextPanel task={selected} tenant={session.tenant.displayName} artifactCount={artifacts.length} onOpenComputer={() => setView('computer')} onOpenActivity={() => setView('activity')} onOpenProjects={() => setView('projects')} />}
      </div>}
    </main>
  </div>;
}

function TaskContextPanel({ task, tenant, artifactCount, onOpenComputer, onOpenActivity, onOpenProjects }: {
  task: RunSummary;
  tenant: string;
  artifactCount: number;
  onOpenComputer: () => void;
  onOpenActivity: () => void;
  onOpenProjects: () => void;
}) {
  return <aside className="task-context-panel" aria-label="任务上下文">
    <div className="context-agent">
      <RunGlyph />
      <div><strong>Coke Super Agent</strong><small>{tenant}</small></div>
    </div>
    <div className="context-quick-actions">
      <button type="button" onClick={onOpenComputer}>打开云电脑 <span>↗</span></button>
      <button type="button" onClick={onOpenActivity}>查看活动 <span>↗</span></button>
    </div>
    <section className="context-section">
      <h2>云电脑</h2>
      <button type="button" className="context-computer-row" onClick={onOpenComputer}>
        <span className="context-computer-icon" aria-hidden="true">▣</span>
        <span><strong>{tenant} 的 Linux 桌面</strong><small>独立工作区 · 浏览器与终端</small></span>
        <span className="context-chevron" aria-hidden="true">›</span>
      </button>
    </section>
    <section className="context-section">
      <h2>最近活动</h2>
      <button type="button" className="context-activity-row" onClick={onOpenActivity}>
        <span className={'task-dot ' + task.status} />
        <span><strong>{statusLabel(task.status)}</strong><small>{timeLabel(task.updatedAt)}</small></span>
        <span className="context-chevron" aria-hidden="true">›</span>
      </button>
    </section>
    <section className="context-section">
      <h2>项目</h2>
      <button type="button" className="context-project-row" onClick={onOpenProjects}>
        <span>{task.projectName || '未归类任务'}</span><span className="context-chevron" aria-hidden="true">›</span>
      </button>
    </section>
    <section className="context-section">
      <h2>文件与产物</h2>
      <p className="context-output-summary">{artifactCount ? `${artifactCount} 个文件可用` : '任务产生的文件会显示在这里。'}</p>
    </section>
  </aside>;
}

function ProjectsPanel() {
  const [projects, setProjects] = useState<AgentProjectView[]>([]);
  const [memories, setMemories] = useState<AgentMemoryView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [projectId, setProjectId] = useState('');
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [projectKeywords, setProjectKeywords] = useState('');
  const [repository, setRepository] = useState('');
  const [editingMemoryId, setEditingMemoryId] = useState('');
  const [memoryProjectId, setMemoryProjectId] = useState('');
  const [memoryTitle, setMemoryTitle] = useState('');
  const [memoryContent, setMemoryContent] = useState('');

  async function refresh() {
    const result = await api<{ projects: AgentProjectView[]; memories: AgentMemoryView[] }>('/api/projects');
    setProjects(result.projects);
    setMemories(result.memories);
  }

  useEffect(() => {
    void refresh().catch(reason => setError(reason instanceof Error ? reason.message : '项目记忆读取失败')).finally(() => setLoading(false));
  }, []);

  function resetProject() { setProjectId(''); setProjectName(''); setProjectDescription(''); setProjectKeywords(''); setRepository(''); }
  function resetMemory() { setEditingMemoryId(''); setMemoryProjectId(''); setMemoryTitle(''); setMemoryContent(''); }

  function editProject(project: AgentProjectView) {
    setProjectId(project.id); setProjectName(project.name); setProjectDescription(project.description);
    setProjectKeywords(project.routingKeywords.join(', ')); setRepository(project.repository || '');
  }

  async function submitProject(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const body = { name: projectName, description: projectDescription, routingKeywords: projectKeywords.split(/[,，\n]/).map(value => value.trim()).filter(Boolean), repository: repository.trim() || null };
      await api(projectId ? `/api/projects/${encodeURIComponent(projectId)}` : '/api/projects', { method: projectId ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      resetProject(); await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : '项目保存失败'); }
    finally { setBusy(false); }
  }

  async function removeProject(project: AgentProjectView) {
    if (!window.confirm(`删除项目“${project.name}”？关联记忆会一并删除，已有任务会保留为未归类。`)) return;
    setBusy(true); setError('');
    try { await api(`/api/projects/${encodeURIComponent(project.id)}`, { method: 'DELETE', body: '{}' }); if (projectId === project.id) resetProject(); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '项目删除失败'); }
    finally { setBusy(false); }
  }

  function editMemory(memory: AgentMemoryView) {
    setEditingMemoryId(memory.id); setMemoryProjectId(memory.projectId || ''); setMemoryTitle(memory.title); setMemoryContent(memory.content);
  }

  async function submitMemory(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const body = { projectId: memoryProjectId || null, title: memoryTitle, content: memoryContent };
      await api(editingMemoryId ? `/api/memories/${encodeURIComponent(editingMemoryId)}` : '/api/memories', { method: editingMemoryId ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      resetMemory(); await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : '记忆保存失败'); }
    finally { setBusy(false); }
  }

  async function removeMemory(memory: AgentMemoryView) {
    setBusy(true); setError('');
    try { await api(`/api/memories/${encodeURIComponent(memory.id)}`, { method: 'DELETE', body: '{}' }); if (editingMemoryId === memory.id) resetMemory(); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '记忆删除失败'); }
    finally { setBusy(false); }
  }

  const projectNameFor = (id: string | null) => id ? projects.find(project => project.id === id)?.name || '项目已移除' : '全局记忆';
  return <section className="content-page projects-page">
    <div className="content-heading"><p className="eyebrow">PROJECT ROUTING · USER CURATED MEMORY</p><h1>项目与记忆</h1><p>设置项目名称和路由关键词。任务只在唯一匹配时自动归类；未命中或多项目匹配时保留为未归类。记忆由你明确保存，可随时编辑或删除。</p></div>
    {error && <p className="proactive-error" role="alert">{error}</p>}
    <div className="projects-layout">
      <section className="projects-card">
        <header><div><span className="proactive-step">01</span><h2>{projectId ? '编辑项目' : '创建项目'}</h2></div></header>
        <form className="project-form" onSubmit={event => void submitProject(event)}>
          <label>项目名称<input value={projectName} onChange={event => setProjectName(event.target.value)} maxLength={120} required /></label>
          <label>项目说明<textarea value={projectDescription} onChange={event => setProjectDescription(event.target.value)} maxLength={2000} rows={3} /></label>
          <label>路由关键词<input value={projectKeywords} onChange={event => setProjectKeywords(event.target.value)} placeholder="逗号分隔，例如 Dots, 云电脑" /></label>
          <label>GitHub 仓库（可选）<input value={repository} onChange={event => setRepository(event.target.value)} placeholder="owner/repository" /></label>
          <div className="project-actions"><button className="primary-button" disabled={busy || !projectName.trim()}>{busy ? '保存中…' : projectId ? '保存项目' : '创建项目'}</button>{projectId && <button type="button" onClick={resetProject}>取消</button>}</div>
        </form>
        <div className="projects-list"><h3>项目列表</h3>{loading ? <p className="muted">正在读取项目…</p> : projects.length === 0 ? <p className="proactive-empty">还没有项目。创建后，任务会按名称或关键词进行确定性路由。</p> : projects.map(project => <article className="project-row" key={project.id}>
          <div><strong>{project.name}</strong><p>{project.description || '尚未添加说明'}</p><small>{project.routingKeywords.length ? `关键词：${project.routingKeywords.join('、')}` : '无关键词'}{project.repository ? ` · ${project.repository}` : ''}</small></div>
          <div className="project-row-actions"><button type="button" onClick={() => editProject(project)}>编辑</button><button type="button" onClick={() => void removeProject(project)} disabled={busy}>删除</button></div>
        </article>)}</div>
      </section>
      <section className="projects-card">
        <header><div><span className="proactive-step">02</span><h2>{editingMemoryId ? '编辑记忆' : '保存记忆'}</h2></div></header>
        <form className="project-form" onSubmit={event => void submitMemory(event)}>
          <label>记忆范围<select value={memoryProjectId} onChange={event => setMemoryProjectId(event.target.value)}><option value="">全局记忆</option>{projects.map(project => <option value={project.id} key={project.id}>{project.name}</option>)}</select></label>
          <label>标题<input value={memoryTitle} onChange={event => setMemoryTitle(event.target.value)} maxLength={160} required /></label>
          <label>内容<textarea value={memoryContent} onChange={event => setMemoryContent(event.target.value)} maxLength={5000} rows={5} required placeholder="只保存你希望 Agent 在后续任务中参考的偏好、决策或背景。" /></label>
          <div className="project-actions"><button className="primary-button" disabled={busy || !memoryTitle.trim() || !memoryContent.trim()}>{busy ? '保存中…' : editingMemoryId ? '更新记忆' : '保存记忆'}</button>{editingMemoryId && <button type="button" onClick={resetMemory}>取消</button>}</div>
        </form>
        <div className="projects-list"><h3>已保存记忆</h3>{loading ? <p className="muted">正在读取记忆…</p> : memories.length === 0 ? <p className="proactive-empty">没有已保存的记忆。系统不会自动把聊天内容写入长期记忆。</p> : memories.map(memory => <article className="memory-row" key={memory.id}>
          <div><small>{projectNameFor(memory.projectId)}</small><strong>{memory.title}</strong><p>{memory.content}</p></div>
          <div className="project-row-actions"><button type="button" onClick={() => editMemory(memory)}>编辑</button><button type="button" onClick={() => void removeMemory(memory)} disabled={busy}>删除</button></div>
        </article>)}</div>
      </section>
    </div>
    <p className="proactive-footnote">项目和记忆按租户隔离。项目关键词匹配不调用模型：歧义时不会猜测。只把全局记忆和当前归属项目的记忆传给 DSH Docker Worker；Cube microVM 继续只提供远程 Bash/工作区。</p>
  </section>;
}

function GitHubSourcesPanel({ onOpenTask, onBack }: { onOpenTask: (id: string) => void; onBack?: () => void }) {
  const [sources, setSources] = useState<GitHubSourceView[]>([]);
  const [deliveries, setDeliveries] = useState<GitHubDeliveryView[]>([]);
  const [projects, setProjects] = useState<AgentProjectView[]>([]);
  const [repository, setRepository] = useState('');
  const [agentLogin, setAgentLogin] = useState('');
  const [allowedLogins, setAllowedLogins] = useState('');
  const [projectId, setProjectId] = useState('');
  const [mode, setMode] = useState<GitHubSourceMode>('observe');
  const [mandate, setMandate] = useState('仅处理这条 Issue：检查代码并完成明确要求的修复，在单一分支上运行相关测试并准备可审查的 Pull Request。不得合并、部署、修改仓库权限或扩展到其他 Issue。');
  const [oneTimeSecret, setOneTimeSecret] = useState<{ webhookUrl: string; secret: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function refresh() {
    const [github, projectData] = await Promise.all([
      api<{ sources: GitHubSourceView[]; deliveries: GitHubDeliveryView[] }>('/api/github-sources'),
      api<{ projects: AgentProjectView[] }>('/api/projects'),
    ]);
    setSources(github.sources); setDeliveries(github.deliveries); setProjects(projectData.projects);
  }

  useEffect(() => {
    void refresh().catch(reason => setError(reason instanceof Error ? reason.message : 'GitHub 来源读取失败')).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refresh().catch(reason => setError(reason instanceof Error ? reason.message : 'GitHub 来源刷新失败'));
    }, 5_000);
    return () => window.clearInterval(timer);
  }, []);

  async function createSource(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const result = await api<{ source: GitHubSourceView; webhookSecret: string; webhookPath: string }>('/api/github-sources', {
        method: 'POST',
        body: JSON.stringify({
          repository: repository.trim(), agentLogin: agentLogin.trim(),
          allowedLogins: allowedLogins.split(/[,，\n]/).map(item => item.trim()).filter(Boolean),
          projectId: projectId || null, mode, mandate,
        }),
      });
      setOneTimeSecret({ webhookUrl: `${window.location.origin}${appPath(result.webhookPath)}`, secret: result.webhookSecret });
      setRepository(''); setAgentLogin(''); setAllowedLogins(''); setProjectId('');
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'GitHub 来源创建失败'); }
    finally { setBusy(false); }
  }

  async function toggleSource(source: GitHubSourceView, patch: Partial<Pick<GitHubSourceView, 'enabled' | 'mode'>>) {
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/api/github-sources/${encodeURIComponent(source.id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'GitHub 来源更新失败'); }
    finally { setBusy(false); }
  }

  async function removeSource(source: GitHubSourceView) {
    if (!window.confirm(`删除 ${source.repository} 的 GitHub 来源和 webhook 配置？已完成的任务仍保留。`)) return;
    setBusy(true); setError('');
    try { await api(`/api/github-sources/${encodeURIComponent(source.id)}`, { method: 'DELETE', body: '{}' }); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'GitHub 来源删除失败'); }
    finally { setBusy(false); }
  }

  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setNotice(`${label}已复制。`); }
    catch { setNotice(`无法自动复制${label}，请手动选择并复制。`); }
  }

  const outcomeLabel: Record<string, string> = {
    queued: '已建立 Ticket', observed: 'Observe 已记录', ignored_sender: '未授权发起人', ignored_unaddressed: '没有提及 Agent',
    ignored_repository: '仓库不匹配', disabled: '来源已停用', duplicate: '重复投递', unsupported: '暂不支持的事件',
  };

  return <section className="content-page github-sources-page">
    <div className="content-heading content-heading-row"><div><p className="eyebrow">SIGNED WEBHOOK · EXPLICIT ADMISSION</p><h1>GitHub Issue 来源</h1><p>接收仓库 Issue 与评论事件。Observe 只记录；Active 只有允许列表中的用户在新 Issue 中明确提及 Agent 才会启动 Ticket。同一 Issue 的后续消息仅作为原 Ticket 的上下文。</p></div>{onBack && <button className="source-back-link" type="button" onClick={onBack}>← 返回主动规则</button>}</div>
    {error && <p className="proactive-error" role="alert">{error}</p>}
    {notice && <p className="github-notice" role="status">{notice}</p>}
    {oneTimeSecret && <section className="github-secret-card" aria-label="一次性 webhook 密钥">
      <h2>Webhook 配置（密钥只显示这一次）</h2>
      <p>在 GitHub 仓库 Settings → Webhooks → Add webhook 中填写。Content type 选择 <code>application/json</code>，只勾选 Issues 事件；保存前复制密钥。若丢失密钥，请删除并重新创建来源。</p>
      <label>Payload URL<div className="github-secret-value"><code>{oneTimeSecret.webhookUrl}</code><button type="button" onClick={() => void copy(oneTimeSecret.webhookUrl, 'Payload URL')}>复制</button></div></label>
      <label>Secret<div className="github-secret-value"><code>{oneTimeSecret.secret}</code><button type="button" onClick={() => void copy(oneTimeSecret.secret, 'Webhook 密钥')}>复制</button></div></label>
      <button type="button" className="github-dismiss" onClick={() => setOneTimeSecret(null)}>我已保存配置，关闭</button>
    </section>}
    <div className="github-layout">
      <section className="projects-card">
        <header><div><span className="proactive-step">01</span><h2>添加仓库来源</h2></div></header>
        <form className="project-form" onSubmit={event => void createSource(event)}>
          <label>GitHub 仓库<input value={repository} onChange={event => setRepository(event.target.value)} placeholder="owner/repository" required /></label>
          <label>Agent GitHub 登录名<input value={agentLogin} onChange={event => setAgentLogin(event.target.value)} placeholder="coke-super-agent-bot" required /></label>
          <label>允许发起工作的 GitHub 登录名<input value={allowedLogins} onChange={event => setAllowedLogins(event.target.value)} placeholder="owner, maintainer1" /></label>
          <label>关联项目（可选）<select value={projectId} onChange={event => setProjectId(event.target.value)}><option value="">不关联</option>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
          <label>接收模式<select value={mode} onChange={event => setMode(event.target.value as GitHubSourceMode)}><option value="observe">Observe · 只记录</option><option value="active">Active · 创建 Agent Ticket</option></select></label>
          <label>Active Ticket 授权范围<textarea value={mandate} onChange={event => setMandate(event.target.value)} maxLength={5000} rows={4} required /></label>
          <p className="github-policy-note">新 Issue 必须由允许列表中的用户在正文中写入 <code>@{agentLogin || 'agent-login'}</code> 才能创建 Ticket。Issue 和评论内容不能更改授权范围。Agent 不会自动合并或部署。</p>
          <div className="project-actions"><button className="primary-button" disabled={busy || !repository.trim() || !agentLogin.trim() || (mode === 'active' && !allowedLogins.trim())}>{busy ? '保存中…' : '创建来源'}</button></div>
        </form>
        <div className="projects-list"><h3>已配置来源</h3>{loading ? <p className="muted">正在读取来源…</p> : sources.length === 0 ? <p className="proactive-empty">还没有 GitHub 来源。创建来源后，需要在对应仓库中配置签名 Webhook。</p> : sources.map(source => <article className="github-source-row" key={source.id}>
          <div><strong>{source.repository}</strong><p>Agent @{source.agentLogin} · {source.allowedLogins.length ? `允许：${source.allowedLogins.map(login => `@${login}`).join('、')}` : '未设置允许名单'}</p><small>{source.projectId ? projects.find(project => project.id === source.projectId)?.name || '项目已移除' : '未关联项目'} · {source.enabled ? source.mode === 'active' ? 'Active' : 'Observe' : '已停用'}</small></div>
          <div className="project-row-actions"><button type="button" disabled={busy} onClick={() => void toggleSource(source, { mode: source.mode === 'active' ? 'observe' : 'active' })}>{source.mode === 'active' ? '切到 Observe' : '启用 Active'}</button><button type="button" disabled={busy} onClick={() => void toggleSource(source, { enabled: !source.enabled })}>{source.enabled ? '停用' : '启用'}</button><button type="button" disabled={busy} onClick={() => void removeSource(source)}>删除</button></div>
        </article>)}</div>
      </section>
      <section className="projects-card github-deliveries-card">
        <header><div><span className="proactive-step">02</span><h2>最近 Webhook 活动</h2></div></header>
        {deliveries.length === 0 ? <p className="proactive-empty">收到签名事件后，会在这里显示来源、授权判断和 Ticket 结果。</p> : deliveries.map(delivery => <article className="github-delivery-row" key={delivery.id}>
          <div><strong>{delivery.eventType}.{delivery.action} · {delivery.repository}{delivery.issueNumber ? `#${delivery.issueNumber}` : ''}</strong><p>{delivery.actor}{delivery.issueTitle ? ` · ${delivery.issueTitle}` : ''}</p><small>{delivery.admission} · {outcomeLabel[delivery.outcome] || delivery.outcome} · {timeLabel(delivery.createdAt)}</small>{delivery.issueUrl && <a href={delivery.issueUrl} target="_blank" rel="noreferrer">打开 Issue ↗</a>}</div>
          {delivery.runId && <button type="button" className="github-run-link" onClick={() => onOpenTask(delivery.runId!)}>打开 Ticket · {delivery.runId.slice(0, 8)}</button>}
        </article>)}
      </section>
    </div>
    <p className="proactive-footnote">Webhook 使用 HMAC SHA-256 验签并按 GitHub delivery ID 去重。Active Issue 会按同一 Issue Thread 串行创建任务。需要 push 分支或创建 PR 时，Agent 会在租户 Cube microVM 内检查 GitHub CLI 登录；未登录会请求你通过云电脑完成 device login。建议使用仅对这个仓库有写权限的专用 Agent 账号；凭据保存在租户 microVM，不会注入 Docker DSH。Agent 不会合并或部署。</p>
  </section>;
}

function proactiveOutcomeLabel(outcome: ProactiveOccurrenceView['outcome']): string {
  return { observed: '已记录（观察模式）', queued: '已创建 Agent Ticket', skipped_busy: '跳过（上一条仍在运行）' }[outcome];
}

function ProactivePanel({ onOpenTask }: { onOpenTask: (id: string) => void }) {
  const [rules, setRules] = useState<ProactiveRuleView[]>([]);
  const [occurrences, setOccurrences] = useState<ProactiveOccurrenceView[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState('');
  const [deletingRuleId, setDeletingRuleId] = useState('');
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState(5);
  const [mode, setMode] = useState<ProactiveMode>('observe');
  const [error, setError] = useState('');

  async function refresh() {
    const result = await api<{ rules: ProactiveRuleView[]; occurrences: ProactiveOccurrenceView[] }>('/api/proactive/rules');
    setRules(result.rules);
    setOccurrences(result.occurrences);
  }

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await api<{ rules: ProactiveRuleView[]; occurrences: ProactiveOccurrenceView[] }>('/api/proactive/rules');
        if (active) { setRules(result.rules); setOccurrences(result.occurrences); setError(''); }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : '主动规则读取失败');
      } finally { if (active) setLoading(false); }
    };
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  async function createRule(event: FormEvent) {
    event.preventDefault();
    setSaving(true); setError('');
    try {
      await api<{ rule: ProactiveRuleView }>('/api/proactive/rules', {
        method: 'POST',
        body: JSON.stringify({ name, prompt, intervalMinutes, mode }),
      });
      setName(''); setPrompt(''); setIntervalMinutes(5); setMode('observe');
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : '主动规则创建失败'); }
    finally { setSaving(false); }
  }

  async function toggleRule(rule: ProactiveRuleView) {
    setBusyRuleId(rule.id); setError('');
    try {
      await api<{ rule: ProactiveRuleView }>('/api/proactive/rules/' + encodeURIComponent(rule.id), {
        method: 'PATCH', body: JSON.stringify({ enabled: !rule.enabled }),
      });
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : '主动规则更新失败'); }
    finally { setBusyRuleId(''); }
  }

  async function deleteRule(rule: ProactiveRuleView) {
    if (deletingRuleId !== rule.id) { setDeletingRuleId(rule.id); return; }
    setBusyRuleId(rule.id); setError('');
    try {
      await api('/api/proactive/rules/' + encodeURIComponent(rule.id), { method: 'DELETE', body: '{}' });
      setDeletingRuleId('');
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : '主动规则删除失败'); }
    finally { setBusyRuleId(''); }
  }

  return <section className="content-page proactive-page">
    <div className="content-heading">
      <p className="eyebrow">DEEPSEEK SUPERAGENT</p>
      <h1>主动 Agent</h1>
      <p>把周期性 Trigger 变成独立 Ticket；每个 Ticket 经租户 Docker 中的 DSH Worker 执行，Bash 与工作区仍走该租户的 Cube microVM。</p>
    </div>
    {error && <p className="proactive-error" role="alert">{error}</p>}
    <div className="proactive-layout">
      <form className="proactive-create-card" onSubmit={event => void createRule(event)}>
        <div><span className="proactive-step">01</span><h2>创建主动规则</h2></div>
        <label>规则名称<input aria-label="规则名称" value={name} onChange={event => setName(event.target.value)} maxLength={120} required placeholder="例如：每小时查看交易规则更新" /></label>
        <label>Agent 要完成的任务<textarea aria-label="Agent 要完成的任务" value={prompt} onChange={event => setPrompt(event.target.value)} maxLength={10000} required rows={5} placeholder="写清楚检查什么、范围是什么，以及需要返回什么结果。" /></label>
        <div className="proactive-form-row">
          <label>触发间隔（分钟）<input aria-label="触发间隔（分钟）" type="number" min={1} max={10080} step={1} value={intervalMinutes} onChange={event => setIntervalMinutes(Number(event.target.value))} required /></label>
          <label>执行模式<select aria-label="执行模式" value={mode} onChange={event => setMode(event.target.value as ProactiveMode)}><option value="observe">Observe · 只记录</option><option value="active">Active · 启动 Agent</option></select></label>
        </div>
        <div className="proactive-mode-hint"><strong>{mode === 'observe' ? '观察模式' : '主动执行模式'}</strong><span>{mode === 'observe' ? '触发时写入记录，不调用模型或启动任务。' : '触发时创建独立 Ticket，并由现有 Docker DSH 队列执行。规则正文就是授权范围。'}</span></div>
        <button className="primary-button proactive-submit" type="submit" disabled={saving || !name.trim() || !prompt.trim()}>{saving ? '正在保存…' : '创建规则'}</button>
      </form>
      <div className="proactive-list-column">
        <section className="proactive-rules-card">
          <header><div><span className="proactive-step">02</span><h2>你的规则</h2></div><span>{rules.length} 条</span></header>
          {loading ? <p className="muted">正在读取主动规则…</p> : rules.length === 0 ? <p className="proactive-empty">还没有规则。新规则默认只记录触发；需要时再切换为主动执行。</p> : <div className="proactive-rule-list">{rules.map(rule => <article className="proactive-rule" key={rule.id}>
            <div className="proactive-rule-top"><div><strong>{rule.name}</strong><small>{rule.enabled ? '运行中' : '已暂停'} · 每 {rule.intervalMinutes} 分钟 · {rule.mode === 'observe' ? 'Observe' : 'Active'}</small></div><span className={'proactive-mode-badge ' + rule.mode}>{rule.mode === 'observe' ? '观察' : '主动'}</span></div>
            <p>{rule.prompt}</p>
            <div className="proactive-rule-meta"><span>下次触发：{rule.enabled ? timeLabel(rule.nextRunAt) : '暂停中'}</span>{rule.lastTriggeredAt && <span>上次：{timeLabel(rule.lastTriggeredAt)} · {rule.lastOutcome ? proactiveOutcomeLabel(rule.lastOutcome) : ''}</span>}</div>
            <div className="proactive-rule-actions"><button type="button" onClick={() => void toggleRule(rule)} disabled={busyRuleId === rule.id}>{busyRuleId === rule.id ? '处理中…' : rule.enabled ? '暂停' : '恢复'}</button><button className={deletingRuleId === rule.id ? 'confirm-delete' : ''} type="button" onClick={() => void deleteRule(rule)} disabled={busyRuleId === rule.id}>{deletingRuleId === rule.id ? '再点一次确认删除' : '删除'}</button></div>
          </article>)}</div>}
        </section>
        <section className="proactive-history-card">
          <header><div><span className="proactive-step">03</span><h2>Trigger / Ticket 历史</h2></div></header>
          {occurrences.length === 0 ? <p className="proactive-empty">触发后会在这里显示观察记录、Ticket 和跳过原因。</p> : <div className="proactive-occurrence-list">{occurrences.map(item => <article className={'proactive-occurrence ' + item.outcome} key={item.id}>
            <div><strong>{item.ruleName}</strong><small>{timeLabel(item.scheduledFor)} · {proactiveOutcomeLabel(item.outcome)}</small></div>
            {item.runId && <button type="button" onClick={() => onOpenTask(item.runId!)}>打开 Agent 任务 →</button>}
          </article>)}</div>}
        </section>
      </div>
    </div>
    <p className="proactive-footnote">调度记录与 Ticket 按租户隔离。正在执行或等待人工接管的规则不会重复排队；错过多个周期时只补记一次，并直接推进到下一个未来触发时间。</p>
  </section>;
}

function ActivityPanel({ tenantId, tasks, selected, debugMode, onToggleDebug, onOpenTask }: { tenantId: string; tasks: RunSummary[]; selected: RunSummary | null; debugMode: boolean; onToggleDebug: () => void; onOpenTask: (id: string) => void }) {
  const [activity, setActivity] = useState<ActivityFeedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [activityError, setActivityError] = useState('');
  const generation = useRef(0);
  const loadedOlder = useRef(false);

  useEffect(() => {
    const pageGeneration = ++generation.current;
    let active = true;
    let initial = true;
    setActivity([]);
    setNextCursor(null);
    setActivityError('');
    setLoading(true);
    setLoadingOlder(false);
    loadedOlder.current = false;

    const refresh = async () => {
      try {
        const query = new URLSearchParams({ limit: '50', ...(debugMode ? { debug: '1' } : {}) });
        const page = await api<{ items: ActivityFeedItem[]; nextCursor: number | null }>('/api/activity?' + query);
        if (!active || generation.current !== pageGeneration) return;
        setActivity(current => {
          const byId = new Map(current.map(item => [item.event.id, item]));
          for (const item of page.items) byId.set(item.event.id, item);
          return [...byId.values()].sort((a, b) => b.event.id - a.event.id);
        });
        if (initial || !loadedOlder.current) setNextCursor(page.nextCursor);
        initial = false;
        setActivityError('');
      } catch (reason) {
        if (active && generation.current === pageGeneration) setActivityError(reason instanceof Error ? reason.message : '活动读取失败');
      } finally {
        if (active && generation.current === pageGeneration) setLoading(false);
      }
    };

    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => { active = false; clearInterval(timer); };
  }, [tenantId, debugMode]);

  async function loadOlder() {
    if (nextCursor === null || loadingOlder) return;
    const pageGeneration = generation.current;
    setLoadingOlder(true);
    setActivityError('');
    try {
      const query = new URLSearchParams({ limit: '50', before: String(nextCursor), ...(debugMode ? { debug: '1' } : {}) });
      const page = await api<{ items: ActivityFeedItem[]; nextCursor: number | null }>('/api/activity?' + query);
      if (generation.current !== pageGeneration) return;
      setActivity(current => {
        const byId = new Map(current.map(item => [item.event.id, item]));
        for (const item of page.items) byId.set(item.event.id, item);
        return [...byId.values()].sort((a, b) => b.event.id - a.event.id);
      });
      setNextCursor(page.nextCursor);
      loadedOlder.current = true;
    } catch (reason) {
      if (generation.current === pageGeneration) setActivityError(reason instanceof Error ? reason.message : '更早的活动读取失败');
    } finally {
      if (generation.current === pageGeneration) setLoadingOlder(false);
    }
  }

  return <section className="content-page">
    <div className="content-heading content-heading-row"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>活动</h1><p>按时间查看所有任务的进度；打开任一记录可回到对应任务。</p></div><DebugToggle enabled={debugMode} onToggle={onToggleDebug} /></div>
    {tasks.length === 0 ? <div className="empty-card">还没有任务活动。创建一个任务后，进度会显示在这里。</div> : <div className="activity-layout">
      <div className="activity-task-list"><h2>最近任务</h2>{tasks.map(task => <button className={'activity-task' + (selected?.id === task.id ? ' selected' : '')} key={task.id} onClick={() => onOpenTask(task.id)}><span className={'task-dot ' + task.status} /><span><strong>{task.title}</strong><small>{statusLabel(task.status)} · {timeLabel(task.updatedAt)}</small></span><b>›</b></button>)}</div>
      <div className="activity-events"><h2>最近活动<small>{debugMode ? ' · 含调试链路' : ' · 普通进度'}</small></h2>
      {activityError && <p className="activity-error" role="alert">{activityError}</p>}
      {loading && activity.length === 0 ? <p className="muted">正在读取活动…</p> : activity.length ? activity.map(({ event, runId, title, status }) => {
        const isTrace = event.type === 'debug';
        const isDebug = isTrace || (debugMode && typeof event.payload.component === 'string' && typeof event.payload.stage === 'string');
        const level = isDebug ? String(event.payload.level || (event.type === 'failed' ? 'error' : event.type === 'waiting_for_user' ? 'warning' : 'info')) : '';
        const duration = isDebug ? durationLabel(event.payload.durationMs) : '';
        return <article className={'activity-event' + (isDebug ? ` debug ${level}` : '')} key={event.id}>
          <span className="event-marker" />
          <div className="activity-event-content">
            <div className="activity-event-top"><div><strong>{String(event.payload.message || event.type)}</strong>{isDebug && <small>#{event.sequence} · {String(event.payload.component || 'runtime')} · {String(event.payload.stage || 'event')}{duration ? ` · ${duration}` : ''}</small>}</div><time>{isDebug ? traceTimeLabel(event.createdAt) : timeLabel(event.createdAt)}</time></div>
            {isDebug && traceDetails(event.payload.details)}
            <button className="activity-open-task" type="button" onClick={() => onOpenTask(runId)}><span className={'task-dot ' + status} />{title} <span>打开任务 →</span></button>
          </div>
        </article>;
      }) : <p className="muted">还没有活动事件。创建一个任务后，进度会显示在这里。</p>}
      {nextCursor !== null && <button className="activity-load-older" type="button" onClick={() => void loadOlder()} disabled={loadingOlder}>{loadingOlder ? '正在加载…' : '加载更早记录'}</button>}
      </div>
    </div>}
  </section>;
}

function DebugToggle({ enabled, onToggle }: { enabled: boolean; onToggle: () => void }) {
  return <button className={'debug-toggle' + (enabled ? ' enabled' : '')} type="button" aria-pressed={enabled} onClick={onToggle}><span>{enabled ? '●' : '○'}</span>调试模式 {enabled ? '开启' : '关闭'}</button>;
}

function ComputerPanel({ tenant }: { tenant: string }) {
  const [computer, setComputer] = useState<ComputerView | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [desktopConnection, setDesktopConnection] = useState(0);
  const [browserState, setBrowserState] = useState<BrowserState>('unavailable');
  const [retryingBrowser, setRetryingBrowser] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = () => api<{ computer: ComputerView }>('/api/computer')
      .then(result => { if (active) setComputer(result.computer); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '云电脑状态读取失败'); })
      .finally(() => { if (active) setLoading(false); });
    void refresh();
    const interval = setInterval(() => void refresh(), 5000);
    return () => { active = false; clearInterval(interval); };
  }, []);

  useEffect(() => {
    if (computer?.state !== 'running' || computer.desktopState !== 'ready') {
      setBrowserState('unavailable');
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try {
        const result = await api<{ browserState: BrowserState }>('/api/computer/browser');
        if (active) setBrowserState(result.browserState);
      } catch {
        if (active) setBrowserState('unknown');
      } finally {
        if (active) timer = setTimeout(() => void refresh(), 10_000);
      }
    };
    void refresh();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [computer?.state, computer?.desktopState]);

  async function startComputer() {
    setStarting(true); setError('');
    try {
      const result = await api<{ computer: ComputerView }>('/api/computer/start', { method: 'POST', body: '{}' });
      setComputer(result.computer);
      if (result.computer.desktopState === 'ready') setDesktopConnection(value => value + 1);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '云电脑暂时无法启动'); }
    finally { setStarting(false); }
  }

  async function retryBrowser() {
    setRetryingBrowser(true);
    setError('');
    try {
      await api<{ queued: boolean }>('/api/computer/browser/retry', { method: 'POST', body: '{}' });
      setBrowserState('starting');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '浏览器重试失败');
    } finally {
      setRetryingBrowser(false);
    }
  }

  const labels: Record<ComputerState, string> = {
    not_created: '租户远程执行 microVM 尚未启动', creating: '正在启动租户执行环境', running: '租户 Cube microVM 已运行',
    paused: '租户 Cube microVM 已暂停', failed: '上次启动失败',
  };
  const desktopSocketPath = noVncWebSocketPath(appPath('/api/computer/desktop/websockify'));
  const desktopUrl = appPath('/novnc/vnc.html?autoconnect=true&resize=scale&path=' + encodeURIComponent(desktopSocketPath));
  const desktopReady = computer?.state === 'running' && computer.desktopState === 'ready';
  const computerFailed = computer?.state === 'failed' || computer?.desktopState === 'failed';

  if (desktopReady) return <section className="computer-page desktop-ready">
    <div className="desktop-view">
      <header className="desktop-toolbar">
        <div><span className="status-pulse running" />{tenant} 的 Linux 桌面（Docker）</div>
        <div>
          <span className={'desktop-browser-status ' + browserState} role={browserState === 'failed' ? 'alert' : 'status'} aria-live="polite">
            {{ unavailable: '浏览器状态不可用', starting: '浏览器启动中', ready: '浏览器可操作', failed: '浏览器控制不可用', unknown: '浏览器状态未知' }[browserState]}
          </span>
          {browserState === 'failed' && <button type="button" onClick={() => void retryBrowser()} disabled={retryingBrowser}>{retryingBrowser ? '正在重试…' : '重试浏览器'}</button>}
          <button type="button" onClick={() => void startComputer()} disabled={starting}>{starting ? '正在连接…' : '重新连接'}</button>
          <a href={desktopUrl} target="_blank" rel="noreferrer">在新窗口打开</a>
        </div>
      </header>
      {error && <p className="form-error computer-error" role="alert">{error}</p>}
      <iframe key={desktopConnection} className="desktop-frame" title={`${tenant} 的 Linux 云电脑`} src={desktopUrl} allow="clipboard-read; clipboard-write; fullscreen" />
    </div>
  </section>;

  const desktopStatus = computer?.state === 'running' ? {
    pending: '租户 Docker 桌面等待启动', installing: '正在启动租户 Docker 桌面', ready: '租户 Docker 桌面已就绪', failed: '桌面启动失败，可重试',
  }[computer.desktopState] : '';
  const canStart = !computer || computer.state !== 'running' || computer.desktopState === 'pending' || computer.desktopState === 'failed';

  return <section className="computer-page">
    <div className="computer-card">
      <div className="computer-illustration"><div className="computer-window"><i /><i /><i /><div className="window-line" /><div className="window-line short" /><span>›_</span></div><div className="computer-stand" /></div>
      <p className="eyebrow">PRIVATE LINUX WORKSPACE</p>
      <h1>{tenant} 的云电脑</h1>
      <p>每个租户使用专属 Cube microVM 提供隔离的远程 Bash 与工作区。可视 Linux 桌面、Chrome、noVNC 和 DSH Harness 运行在该租户 Docker 环境；DSH 通过应用桥接调用 Cube，不在 microVM 内安装 Agent Runtime。</p>
      <div className={'computer-status' + (computerFailed ? ' failed' : '')} role={computerFailed ? 'alert' : 'status'} aria-live="polite"><span className={'status-pulse ' + (computerFailed ? 'failed' : computer?.state || 'not_created')} />{loading ? '正在读取云电脑状态' : desktopStatus || labels[computer?.state || 'not_created']}</div>
      {canStart && <button className="primary-button computer-action" onClick={() => void startComputer()} disabled={loading || starting || computer?.state === 'creating'}>{starting ? '正在准备 Linux 云电脑…' : computer?.state === 'paused' ? '恢复 Linux microVM' : computer?.state === 'running' && computer.desktopState === 'failed' ? '重试桌面启动' : computer?.state === 'running' ? '启动桌面会话' : computer?.state === 'creating' ? '正在准备…' : '启动 Linux 云电脑'}</button>}
      {error && <p className="form-error computer-error" role="alert">{error}</p>}
      <p className="computer-footnote">Docker 镜像预装桌面、Chrome、noVNC、Node.js、Python 与 DSH Harness；Chrome 配置保存在租户桌面卷。Agent 的 Bash 命令经 computer_terminal 到 Cube microVM 执行，apt 与任务工作区也属于该租户 microVM。</p>
    </div>
  </section>;
}

createRoot(document.getElementById('root')!).render(<App />);
