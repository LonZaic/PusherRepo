const path = require('path');
const fs = require('fs');
const { app } = require('electron');

function getMemoryDir() {
  return path.join(app.getPath('userData'), 'memory');
}

function getMemoryFilePath() {
  return path.join(getMemoryDir(), 'memory.json');
}

function ensureMemoryDir() {
  const dir = getMemoryDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function loadAllMemories() {
  try {
    const fp = getMemoryFilePath();
    if (!fs.existsSync(fp)) return [];
    return JSON.parse(fs.readFileSync(fp, 'utf-8'));
  } catch (err) {
    console.error('[memoryManager] loadAllMemories error:', err.message);
    return [];
  }
}

function saveAllMemories(memories) {
  try {
    ensureMemoryDir();
    fs.writeFileSync(getMemoryFilePath(), JSON.stringify(memories, null, 2), 'utf-8');
  } catch (err) {
    console.error('[memoryManager] saveAllMemories error:', err.message);
    throw err;
  }
}

function addMemory(entry) {
  const memories = loadAllMemories();
  // If this entry replaces an older one, mark the old one superseded
  if (entry.replaces) {
    const oldIdx = memories.findIndex(m => m.id === entry.replaces || m.status === 'active' && m.content === entry.content);
    if (oldIdx >= 0) {
      memories[oldIdx].status = 'superseded';
      memories[oldIdx].supersededBy = entry.id;
      memories[oldIdx].updatedAt = new Date().toISOString();
    }
  }
  memories.push(entry);
  saveAllMemories(memories);
  return entry;
}

function updateMemory(memoryId, updates) {
  const memories = loadAllMemories();
  const idx = memories.findIndex(m => m.id === memoryId);
  if (idx === -1) return false;
  memories[idx] = { ...memories[idx], ...updates, updatedAt: new Date().toISOString() };
  // User-modified entries won't be auto-superseded
  if (updates.status === 'user_modified') {
    memories[idx].status = 'user_modified';
  }
  saveAllMemories(memories);
  return true;
}

function deleteMemory(memoryId) {
  const memories = loadAllMemories();
  const filtered = memories.filter(m => m.id !== memoryId);
  if (filtered.length === memories.length) return false;
  saveAllMemories(filtered);
  return true;
}

function searchMemories(query, options = {}) {
  const memories = loadAllMemories();
  const { project, type, limit } = options;
  const keywords = query.toLowerCase().split(/\s+/).filter(Boolean);

  let filtered = memories.filter(m => m.status !== 'superseded' || options.includeSuperseded);

  if (project) {
    filtered = filtered.filter(m => m.project === project);
  }
  if (type) {
    filtered = filtered.filter(m => m.type === type);
  }

  if (!query || keywords.length === 0) {
    return filtered.sort((a, b) => b.importance - a.importance).slice(0, limit || 50);
  }

  const scored = filtered.map(m => {
    const haystack = (m.content + ' ' + (m.tags || []).join(' ') + ' ' + m.project).toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (haystack.includes(kw)) score++;
      if (m.content.toLowerCase().includes(kw)) score += 2;
      if (m.type === kw) score += 3;
    }
    return { m, score };
  });

  return scored
    .filter(r => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit || 10)
    .map(r => r.m);
}

function generateContextMarkdown(memories) {
  if (!memories || memories.length === 0) return '';

  const sections = {
    task_state: { title: '当前任务状态', items: [] },
    design_decision: { title: '设计决策', items: [] },
    truth_source: { title: '事实来源', items: [] },
    user_preference: { title: '用户偏好', items: [] },
  };

  for (const m of memories) {
    const sec = sections[m.type];
    if (sec) sec.items.push(m);
  }

  let md = '';
  for (const [type, sec] of Object.entries(sections)) {
    if (sec.items.length === 0) continue;
    md += `### ${sec.title}\n`;
    for (const item of sec.items) {
      const tagStr = (item.tags || []).map(t => `#${t}`).join(' ');
      md += `- ${item.content}${tagStr ? ' (' + tagStr + ')' : ''}\n`;
    }
    md += '\n';
  }
  return md.trim();
}

function getMemoriesByProject(projectName) {
  const memories = loadAllMemories();
  return memories
    .filter(m => m.project === projectName)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function getActiveMemories() {
  const memories = loadAllMemories();
  return memories.filter(m => m.status === 'active' || m.status === 'user_modified');
}

// ---- MemoryDoc persistence ----

function getDocsFilePath() {
  return path.join(getMemoryDir(), 'docs.json');
}

function loadAllMemoryDocs() {
  try {
    const fp = getDocsFilePath();
    if (!fs.existsSync(fp)) return [];
    const raw = fs.readFileSync(fp, 'utf-8');
    const docs = JSON.parse(raw);
    return (Array.isArray(docs) ? docs : []).map(d => ({
      id: d.id || '',
      name: d.name || '',
      content: d.content || '',
      projectName: d.projectName || null,
      conversationType: d.conversationType || 'chat',
      updatedAt: d.updatedAt || Date.now(),
    }));
  } catch (err) {
    console.error('[memoryManager] loadAllMemoryDocs error:', err.message);
    return [];
  }
}

function saveAllMemoryDocs(docs) {
  try {
    ensureMemoryDir();
    const cleaned = (Array.isArray(docs) ? docs : []).map(d => ({
      id: d.id,
      name: d.name,
      content: d.content || '',
      projectName: d.projectName || null,
      conversationType: d.conversationType || 'chat',
      updatedAt: d.updatedAt || Date.now(),
    }));
    fs.writeFileSync(getDocsFilePath(), JSON.stringify(cleaned, null, 2), 'utf-8');
  } catch (err) {
    console.error('[memoryManager] saveAllMemoryDocs error:', err.message);
    throw err;
  }
}

function deleteMemoryDoc(docId) {
  try {
    const docs = loadAllMemoryDocs();
    const filtered = docs.filter(d => d.id !== docId);
    if (filtered.length === docs.length) return false;
    saveAllMemoryDocs(filtered);
    return true;
  } catch (err) {
    console.error('[memoryManager] deleteMemoryDoc error:', err.message);
    return false;
  }
}

module.exports = {
  getMemoryDir,
  getMemoryFilePath,
  loadAllMemories,
  saveAllMemories,
  addMemory,
  updateMemory,
  deleteMemory,
  searchMemories,
  generateContextMarkdown,
  getMemoriesByProject,
  getActiveMemories,
  loadAllMemoryDocs,
  saveAllMemoryDocs,
  deleteMemoryDoc,
};
