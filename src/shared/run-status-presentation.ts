import type { RunDetail, RunStatus } from './types.ts';

export interface RunStatusPresentation {
  message: string;
  tone: 'info' | 'warning' | 'danger';
}

const defaultMessages: Record<RunStatus, string> = {
  queued: '任务已进入队列，租户 Docker DSH Worker 将通过 Cube microVM 执行远程命令。',
  working: '租户 Docker DSH Worker 正在通过 Cube microVM 访问隔离工作区。',
  waiting_for_user: 'Agent 已暂停自动操作。请先查看任务活动中的接管原因；若页面提示浏览器或应用不安全，请不要在该会话输入密码或验证码。',
  done: '任务活动已保存。',
  failed: '运行失败；打开调试模式查看失败阶段和完整链路。',
  stopped: '任务已停止。',
};

const googleAutomatedBrowserRefusal = /Google 拒绝了当前自动化控制的 Chrome 登录会话|Google refused the automation-controlled browser sign-in/iu;

export function getRunStatusPresentation(status: RunStatus, detail: RunDetail | null): RunStatusPresentation {
  if (status !== 'waiting_for_user') {
    return { message: defaultMessages[status], tone: status === 'failed' ? 'danger' : 'info' };
  }

  const event = [...(detail?.events || [])].reverse().find(item => item.type === 'waiting_for_user');
  const handoffMessage = typeof event?.payload.message === 'string' ? event.payload.message.trim() : '';
  if (googleAutomatedBrowserRefusal.test(handoffMessage)) {
    return {
      message: 'Google 拒绝了当前自动化控制的 Chrome 登录。Agent 已停止该会话中的浏览器、桌面和终端操作与重试。不要在这个 Chrome 会话输入密码或验证码；请改用你信任且受 Google 支持的真人操作浏览器或授权连接器，然后再继续。',
      tone: 'danger',
    };
  }

  return { message: handoffMessage || defaultMessages.waiting_for_user, tone: 'warning' };
}
