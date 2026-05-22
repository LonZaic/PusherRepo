import React, { useEffect, useState, useCallback, useMemo } from 'react';

interface MemoryPanelProps {
  open: boolean;
  memories: MemoryEntry[];
  onClose: () => void;
  onUpdateMemory: (memoryId: string, updates: Partial<MemoryEntry>) => void;
  onDeleteMemory: (memoryId: string) => void;
  onRefresh: () => void;
}

const TYPE_LABELS: Record<string, { label: string; icon: string }> = {
  task_state: { label: '任务状态', icon: '📋' },
  design_decision: { label: '设计决策', icon: '💡' },
  truth_source: { label: '事实来源', icon: '📁' },
  user_preference: { label: '用户偏好', icon: '⚙️' },
};

const TYPE_FILTERS = [
  { value: '', label: '全部' },
  { value: 'task_state', label: '📋 任务' },
  { value: 'design_decision', label: '💡 决策' },
  { value: 'truth_source', label: '📁 事实' },
  { value: 'user_preference', label: '⚙️ 偏好' },
];

const STATUS_COLORS: Record<string, string> = {
  active: '#a6e3a1',
  superseded: '#6c7086',
  user_modified: '#f9e2af',
};

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    const now = Date.now();
    const diff = now - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return '刚刚';
    if (mins < 60) return mins + ' 分钟前';
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + ' 小时前';
    return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  } catch { return ''; }
}

function MemoryPanel({ open, memories, onClose, onUpdateMemory, onDeleteMemory, onRefresh }: MemoryPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [showSuperseded, setShowSuperseded] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2000);
  };

  const filtered = useMemo(() => {
    let list = memories.filter(m => showSuperseded || m.status !== 'superseded');
    if (typeFilter) list = list.filter(m => m.type === typeFilter);
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(m =>
        m.content.toLowerCase().includes(q) ||
        (m.tags || []).some(t => t.toLowerCase().includes(q)) ||
        (m.project || '').toLowerCase().includes(q)
      );
    }
    return list.sort((a, b) => b.importance - a.importance);
  }, [memories, typeFilter, searchQuery, showSuperseded]);

  const projects = useMemo(() => {
    const set = new Set<string>();
    for (const m of memories) { if (m.project) set.add(m.project); }
    return Array.from(set).sort();
  }, [memories]);

  const startEdit = (id: string, value: string) => {
    setEditingId(id);
    setEditValue(value);
  };

  const saveEdit = () => {
    if (editingId) {
      onUpdateMemory(editingId, { content: editValue, status: 'user_modified' });
      showToast('记忆已更新');
    }
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    onDeleteMemory(id);
    setDeleteConfirm(null);
    showToast('记忆已删除');
  };

  const handleSupersede = (id: string) => {
    onUpdateMemory(id, { status: 'superseded' });
    showToast('记忆已标记为被替代');
  };

  const handleRestore = (id: string) => {
    onUpdateMemory(id, { status: 'active' });
    showToast('记忆已恢复');
  };

  if (!open) return null;

  return (
    <div className="memory-panel">
      {/* Header */}
      <div className="memory-panel-header">
        <div className="memory-panel-title-area">
          <span className="memory-panel-icon">🧠</span>
          <h3>项目记忆</h3>
          <span className="memory-panel-count">{filtered.length}</span>
        </div>
        <div className="memory-panel-header-actions">
          <button className="memory-panel-action-btn" onClick={onRefresh} title="刷新">🔄</button>
          <button className="memory-panel-action-btn" onClick={onClose} title="关闭">&times;</button>
        </div>
      </div>

      {/* Search + Filters */}
      <div className="memory-panel-toolbar">
        <input
          className="memory-search-input"
          placeholder="搜索记忆..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
        <select
          className="memory-type-filter"
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
        >
          {TYPE_FILTERS.map(f => (
            <option key={f.value} value={f.value}>{f.label}</option>
          ))}
        </select>
        <label className="memory-superseded-toggle" title="显示被替代的记忆">
          <input
            type="checkbox"
            checked={showSuperseded}
            onChange={e => setShowSuperseded(e.target.checked)}
          />
          含旧版
        </label>
      </div>

      {/* Body */}
      <div className="memory-panel-body">
        {memories.length === 0 ? (
          <div className="memory-empty">
            <div className="memory-empty-icon">🧠</div>
            <div>暂无项目记忆</div>
            <div className="memory-empty-hint">
              启用笔记模式后，AI 会自动从对话中提取项目记忆
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="memory-empty">
            <div>无匹配记忆</div>
          </div>
        ) : (
          <div className="memory-list">
            {filtered.map(m => {
              const typeInfo = TYPE_LABELS[m.type] || { label: m.type, icon: '📌' };
              const isActive = m.status === 'active' || m.status === 'user_modified';
              const isUserModified = m.status === 'user_modified';
              return (
                <div
                  key={m.id}
                  className={`memory-card ${!isActive ? 'memory-superseded' : ''} ${isUserModified ? 'memory-modified' : ''}`}
                  style={{ borderLeftColor: STATUS_COLORS[m.status] || '#6c7086' }}
                >
                  <div className="memory-card-body">
                    {/* Type badge + content */}
                    <div className="memory-card-top">
                      <span className="memory-type-badge" title={typeInfo.label}>
                        {typeInfo.icon} {typeInfo.label}
                      </span>
                      {m.confidence === 'low' && (
                        <span className="memory-confidence-badge" title="AI 低置信度">⚠️ 低置信</span>
                      )}
                      {isUserModified && (
                        <span className="memory-modified-badge">✏️ 已修改</span>
                      )}
                      <span className="memory-importance" title={'重要性: ' + m.importance + '/5'}>
                        {'★'.repeat(m.importance)}{'☆'.repeat(5 - m.importance)}
                      </span>
                    </div>

                    {/* Content */}
                    {editingId === m.id ? (
                      <textarea
                        className="memory-edit-input"
                        value={editValue}
                        onChange={e => setEditValue(e.target.value)}
                        onBlur={saveEdit}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && e.ctrlKey) saveEdit();
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                      />
                    ) : (
                      <div
                        className="memory-content"
                        onClick={() => startEdit(m.id, m.content)}
                        title="点击编辑"
                      >
                        {m.content}
                      </div>
                    )}

                    {/* Metadata row */}
                    <div className="memory-card-meta">
                      {m.project && <span className="memory-project">{m.project}</span>}
                      {m.tags && m.tags.map(t => (
                        <span className="memory-tag" key={t}>{t}</span>
                      ))}
                      <span className="memory-time">{formatTime(m.updatedAt)}</span>
                    </div>

                    {/* Actions */}
                    <div className="memory-card-actions">
                      {isActive ? (
                        <>
                          <button
                            className="memory-action-btn"
                            onClick={() => startEdit(m.id, m.content)}
                            title="编辑"
                          >✏️</button>
                          <button
                            className="memory-action-btn"
                            onClick={() => handleSupersede(m.id)}
                            title="标记为被替代"
                          >📦</button>
                          {deleteConfirm === m.id ? (
                            <>
                              <button
                                className="memory-action-btn memory-action-danger"
                                onClick={() => handleDelete(m.id)}
                              >确认</button>
                              <button
                                className="memory-action-btn"
                                onClick={() => setDeleteConfirm(null)}
                              >取消</button>
                            </>
                          ) : (
                            <button
                              className="memory-action-btn memory-action-danger"
                              onClick={() => setDeleteConfirm(m.id)}
                              title="删除"
                            >🗑️</button>
                          )}
                        </>
                      ) : (
                        <button
                          className="memory-action-btn memory-action-restore"
                          onClick={() => handleRestore(m.id)}
                          title="恢复为活跃"
                        >🔄 恢复</button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {toast && <div className="memory-panel-toast">{toast}</div>}
    </div>
  );
}

export default MemoryPanel;
