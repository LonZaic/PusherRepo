const fs = require('fs');
const path = require('path');
const os = require('os');

const MARKER_START = '<!-- TERMPUSHER_START -->';
const MARKER_END = '<!-- TERMPUSHER_END -->';

const KNOWN_CONFIGS = {
  'claude-md-global': {
    name: 'CLAUDE.md (全局)',
    path: path.join(os.homedir(), '.claude', 'CLAUDE.md'),
    format: 'claude-md',
  },
  'claude-md-project': {
    name: 'CLAUDE.md (项目)',
    path: null, // set at runtime from cwd
    format: 'claude-md',
  },
  'agents-md': {
    name: 'AGENTS.md',
    path: null, // set at runtime from cwd
    format: 'agents-md',
  },
};

function resolveProjectConfigPath(cwd, configKey) {
  if (configKey === 'claude-md-project') {
    return path.join(cwd, 'CLAUDE.md');
  }
  if (configKey === 'agents-md') {
    return path.join(cwd, 'AGENTS.md');
  }
  return KNOWN_CONFIGS[configKey]?.path || null;
}

function readConfigFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return '';
  }
}

function parseConfigSections(content) {
  // Extract content outside TERMPUSHER markers (user's own content)
  const userSections = [];
  const termpushSections = [];

  const lines = content.split('\n');
  let insideTermpush = false;
  let currentUserBlock = [];
  let currentTermpushBlock = [];

  for (const line of lines) {
    if (line.trim() === MARKER_START) {
      if (currentUserBlock.length > 0) {
        userSections.push(currentUserBlock.join('\n'));
        currentUserBlock = [];
      }
      insideTermpush = true;
      continue;
    }
    if (line.trim() === MARKER_END) {
      if (currentTermpushBlock.length > 0) {
        termpushSections.push(currentTermpushBlock.join('\n'));
        currentTermpushBlock = [];
      }
      insideTermpush = false;
      continue;
    }
    if (insideTermpush) {
      currentTermpushBlock.push(line);
    } else {
      currentUserBlock.push(line);
    }
  }
  // Flush remaining
  if (currentUserBlock.length > 0) {
    userSections.push(currentUserBlock.join('\n'));
  }

  return {
    userContent: userSections.join('\n').trim(),
    termpushContent: termpushSections.join('\n').trim(),
  };
}

function buildTermpushSection({ memories, notes, toolDocs, projectInfo }) {
  let md = '## TermPusherPad\n\n';

  if (toolDocs && toolDocs.length > 0) {
    md += '### 可用工具 (localhost:19527)\n\n';
    for (const tool of toolDocs) {
      md += `- \`${tool.method} ${tool.path}\` — ${tool.description}\n`;
    }
    md += '\n以上工具用于操作 TermPusherPad 的数据。'
      + '当用户要求存储/查询/修改自定义命令、记忆、笔记或项目状态时，'
      + '必须使用 curl 调用对应 API，不要只口头承诺。\n\n';
  }

  if (memories && memories.length > 0) {
    md += '### 项目记忆\n\n';
    const sections = {
      task_state: '当前任务状态',
      design_decision: '设计决策',
      truth_source: '事实来源',
      user_preference: '用户偏好',
    };
    for (const m of memories) {
      const title = sections[m.type] || m.type;
      md += `- [${title}] ${m.content}\n`;
    }
    md += '\n';
  }

  if (notes && notes.length > 0) {
    md += '### 学习笔记\n\n';
    for (const n of notes) {
      const tags = (n.tags || []).map(t => `#${t}`).join(' ');
      md += `- ${n.title}: ${n.summary.slice(0, 120)}${n.summary.length > 120 ? '...' : ''} ${tags}\n`;
    }
    md += '\n';
  }

  if (projectInfo) {
    md += '### 项目信息\n\n';
    md += `- **名称**: ${projectInfo.name || 'Unknown'}\n`;
    md += `- **阶段**: ${projectInfo.stage || 'Unknown'}\n`;
    md += `- **技术栈**: ${projectInfo.stack || 'Unknown'}\n`;
    md += '\n';
  }

  return MARKER_START + '\n' + md.trim() + '\n' + MARKER_END;
}

function injectTermpushContent(existingContent, termpushBlock) {
  const lines = existingContent.split('\n');
  let insideTermpush = false;
  let startIdx = -1;
  let endIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === MARKER_START) {
      insideTermpush = true;
      startIdx = i;
      continue;
    }
    if (lines[i].trim() === MARKER_END) {
      endIdx = i;
      break;
    }
  }

  if (startIdx >= 0 && endIdx >= 0) {
    // Replace existing TERMPUSHER block
    const before = lines.slice(0, startIdx);
    const after = lines.slice(endIdx + 1);
    const newLines = termpushBlock.split('\n');
    return [...before, ...newLines, ...after].join('\n');
  }

  // No existing block, append
  const trimmed = existingContent.trimEnd();
  return trimmed + '\n\n' + termpushBlock + '\n';
}

function writeConfigFile(filePath, content) {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, content, 'utf-8');
    return true;
  } catch (err) {
    console.error('[configInterchange] writeConfigFile error:', err.message);
    return false;
  }
}

function importConfig(filePath) {
  const content = readConfigFile(filePath);
  if (!content) return { userContent: '', termpushContent: '', sections: [] };

  const parsed = parseConfigSections(content);

  // Parse all ## headings from user content
  const sections = [];
  const headingRe = /^##\s+(.+)$/gm;
  let match;
  while ((match = headingRe.exec(content)) !== null) {
    sections.push({ heading: match[1].trim() });
  }

  return { ...parsed, sections, raw: content };
}

function exportConfig({ filePath, memories, notes, toolDocs, projectInfo }) {
  const existingContent = readConfigFile(filePath);
  const termpushBlock = buildTermpushSection({ memories, notes, toolDocs, projectInfo });
  const newContent = injectTermpushContent(existingContent, termpushBlock);
  return writeConfigFile(filePath, newContent);
}

function syncAllConfigs({ cwd, memories, notes, toolDocs, projectInfo }) {
  const results = [];

  // Global CLAUDE.md
  const globalPath = KNOWN_CONFIGS['claude-md-global'].path;
  const globalOk = exportConfig({
    filePath: globalPath,
    memories,
    notes,
    toolDocs,
    projectInfo,
  });
  results.push({ key: 'claude-md-global', path: globalPath, ok: globalOk });

  // Project CLAUDE.md (if cwd is set)
  if (cwd) {
    const projectClaudePath = resolveProjectConfigPath(cwd, 'claude-md-project');
    const projectOk = exportConfig({
      filePath: projectClaudePath,
      memories,
      notes,
      toolDocs,
      projectInfo,
    });
    results.push({ key: 'claude-md-project', path: projectClaudePath, ok: projectOk });

    // AGENTS.md
    const agentsPath = resolveProjectConfigPath(cwd, 'agents-md');
    const agentsOk = exportConfig({
      filePath: agentsPath,
      memories,
      notes,
      toolDocs,
      projectInfo,
    });
    results.push({ key: 'agents-md', path: agentsPath, ok: agentsOk });
  }

  return results;
}

function detectDifferences(existingContent, termpushBlock) {
  const parsed = parseConfigSections(existingContent);
  const existingTermpush = parsed.termpushContent;
  const newTermpush = termpushBlock.replace(MARKER_START + '\n', '').replace('\n' + MARKER_END, '').trim();
  return {
    hasExisting: existingTermpush.length > 0,
    changed: existingTermpush !== newTermpush,
    existing: existingTermpush,
    incoming: newTermpush,
  };
}

module.exports = {
  MARKER_START,
  MARKER_END,
  KNOWN_CONFIGS,
  readConfigFile,
  parseConfigSections,
  buildTermpushSection,
  injectTermpushContent,
  writeConfigFile,
  importConfig,
  exportConfig,
  syncAllConfigs,
  resolveProjectConfigPath,
  detectDifferences,
};
