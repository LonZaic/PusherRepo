const { loadAllMemories, getActiveMemories } = require('./memoryManager');
const { loadAllNotes } = require('./noteManager');

function buildHandoffDoc({ projectName, projectCwd, projectStack, projectStage }) {
  const memories = loadAllMemories();
  const notes = loadAllNotes();

  const projectMemories = projectName
    ? memories.filter(m => m.project === projectName && m.status !== 'superseded')
    : memories.filter(m => m.status !== 'superseded');

  const taskStates = projectMemories.filter(m => m.type === 'task_state');
  const decisions = projectMemories.filter(m => m.type === 'design_decision');
  const truths = projectMemories.filter(m => m.type === 'truth_source');
  const prefs = projectMemories.filter(m => m.type === 'user_preference');

  // Find blocked items
  const blocked = taskStates.filter(m => (m.tags || []).includes('blocked'));
  const done = taskStates.filter(m => (m.tags || []).includes('done'));
  const inProgress = taskStates.filter(m => !(m.tags || []).includes('done') && !(m.tags || []).includes('blocked'));

  const now = new Date().toLocaleString('zh-CN');

  let md = `# 项目交接：${projectName || 'Unknown'}\n`;
  md += `生成时间：${now}\n\n`;
  md += '---\n\n';

  // 1. Project Identity
  md += '## 1. 项目身份\n\n';
  md += `- **项目名称**：${projectName || '未知'}\n`;
  md += `- **当前阶段**：${projectStage || '未设定'}\n`;
  md += `- **工作目录**：${projectCwd || '未设定'}\n`;
  md += `- **技术栈**：${projectStack || '未设定'}\n\n`;

  // 2. Current Task Status
  md += '## 2. 当前任务状态\n\n';
  if (done.length > 0) {
    md += '### ✅ 已完成\n\n';
    for (const t of done) md += `- ${t.content}\n`;
    md += '\n';
  }
  if (inProgress.length > 0) {
    md += '### 🔄 进行中\n\n';
    for (const t of inProgress) md += `- ${t.content}\n`;
    md += '\n';
  }
  if (blocked.length > 0) {
    md += '### ⚠️ 阻塞\n\n';
    for (const t of blocked) md += `- ${t.content}\n`;
    md += '\n';
  }
  if (taskStates.length === 0) {
    md += '暂无任务状态记录。\n\n';
  }

  // 3. Design Decisions
  md += '## 3. 设计决策\n\n';
  if (decisions.length > 0) {
    for (const d of decisions) {
      md += `- **${d.content}**\n`;
      if (d.context) md += `  - 背景：${d.context}\n`;
      md += `  - 记录时间：${d.createdAt}\n`;
    }
    md += '\n';
  } else {
    md += '暂无记录。\n\n';
  }

  // 4. Facts & Truth Sources
  md += '## 4. 事实来源\n\n';
  if (truths.length > 0) {
    for (const t of truths) md += `- ${t.content}\n`;
    md += '\n';
  } else {
    md += '暂无记录。\n\n';
  }

  // 5. User Preferences
  md += '## 5. 用户偏好与风格\n\n';
  if (prefs.length > 0) {
    for (const p of prefs) md += `- ${p.content}\n`;
    md += '\n';
  } else {
    md += '暂无记录。\n\n';
  }

  // 6. Known Issues (tagged bug)
  const bugs = projectMemories.filter(m => (m.tags || []).includes('bug') || (m.tags || []).includes('风险'));
  md += '## 6. 已知问题与风险\n\n';
  if (bugs.length > 0) {
    for (const b of bugs) md += `- ${b.content}\n`;
    md += '\n';
  } else {
    md += '暂无记录。\n\n';
  }

  // 7. Next Priorities
  const priorities = projectMemories.filter(m => (m.tags || []).some(t => t.startsWith('P')));
  md += '## 7. 下一步优先级\n\n';
  if (priorities.length > 0) {
    for (const p of priorities) md += `- ${p.content}\n`;
    md += '\n';
  } else {
    md += '暂无明确优先级。\n\n';
  }

  // 8. Recent Learning Notes
  const recentNotes = notes.slice(-10).reverse();
  md += '## 8. 最近学习笔记\n\n';
  if (recentNotes.length > 0) {
    for (const n of recentNotes) {
      md += `- **${n.title}**: ${n.summary.slice(0, 100)}${n.summary.length > 100 ? '...' : ''}\n`;
    }
    md += '\n';
  } else {
    md += '暂无笔记。\n\n';
  }

  // 9. Runbook
  md += '## 9. 运行与调试\n\n';
  md += `- **开发启动**：npm run start\n`;
  md += `- **构建**：npm run build\n`;
  md += `- **数据存储位置**：%APPDATA%/term-pusher-pad/\n`;
  md += `- **终端类型**：xterm.js + node-pty (ConPTY on Windows)\n`;
  md += `- **通信方式**：Electron IPC (主进程 ↔ 渲染进程)\n`;

  return md;
}

function buildProjectStateJson(projectName) {
  const memories = projectName
    ? loadAllMemories().filter(m => m.project === projectName)
    : getActiveMemories();

  const state = {
    project: projectName || 'unknown',
    updatedAt: new Date().toISOString(),
    taskStates: memories.filter(m => m.type === 'task_state').map(m => ({
      content: m.content,
      status: (m.tags || []).includes('done') ? 'done' :
              (m.tags || []).includes('blocked') ? 'blocked' : 'in_progress',
      createdAt: m.createdAt,
    })),
    designDecisions: memories.filter(m => m.type === 'design_decision').map(m => ({
      content: m.content,
      context: m.context,
      createdAt: m.createdAt,
    })),
    truthSources: memories.filter(m => m.type === 'truth_source').map(m => m.content),
    userPreferences: memories.filter(m => m.type === 'user_preference').map(m => m.content),
    bugs: memories.filter(m => (m.tags || []).includes('bug')).map(m => m.content),
  };

  return JSON.stringify(state, null, 2);
}

module.exports = { buildHandoffDoc, buildProjectStateJson };
