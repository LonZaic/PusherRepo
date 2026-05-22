import React, { useState, useMemo } from 'react';

interface NotesPanelProps {
  open: boolean;
  notes: LearningNote[];
  onClose: () => void;
  onUpdateNote: (noteId: string, updates: Partial<LearningNote>) => void;
  onDeleteNote: (noteId: string) => void;
  onExport: (noteIds: string[]) => void;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return '刚刚';
    if (mins < 60) return mins + ' 分钟前';
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + ' 小时前';
    const days = Math.floor(hours / 24);
    if (days < 7) return days + ' 天前';
    return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  } catch { return ''; }
}

/** Deterministic color from a string — used for book spine colors */
function stringColor(s: string): string {
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = s.charCodeAt(i) + ((hash << 5) - hash);
  const palette = [
    '#f38ba8', '#a6e3a1', '#89b4fa', '#f9e2af', '#94e2d5',
    '#cba6f7', '#fab387', '#74c7ec', '#eba0ac', '#b4befe',
    '#a6adc8', '#f5c2e7', '#b5e8e0', '#eed49f', '#8caaee',
  ];
  return palette[Math.abs(hash) % palette.length];
}

type ViewMode = 'all' | 'single';

function NotesPanel({ open, notes, onClose, onUpdateNote, onDeleteNote, onExport }: NotesPanelProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [expandedQA, setExpandedQA] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editField, setEditField] = useState<'title' | 'summary' | null>(null);
  const [editValue, setEditValue] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('all');
  const [activeSession, setActiveSession] = useState<string | null>(null);

  const groups = useMemo(() => {
    const map = new Map<string, { notes: LearningNote[]; label: string }>();
    let idx = 0;
    for (const n of notes) {
      const key = n.sessionId || n.tabId || '未分类';
      if (!map.has(key)) {
        idx++;
        // Derive a human label from the note's title/question
        const label = n.title
          ? n.title.slice(0, 24) + (n.title.length > 24 ? '…' : '')
          : n.question
            ? n.question.slice(0, 24) + (n.question.length > 24 ? '…' : '')
            : `对话 ${idx}`;
        map.set(key, { notes: [], label });
      }
      map.get(key)!.notes.push(n);
    }
    // Sort by creation time (newest first)
    return Array.from(map.entries())
      .map(([key, val]) => ({ key, ...val }))
      .sort((a, b) => {
        const ta = Math.max(...a.notes.map(n => new Date(n.createdAt).getTime()));
        const tb = Math.max(...b.notes.map(n => new Date(n.createdAt).getTime()));
        return tb - ta;
      });
  }, [notes]);

  const totalSessions = groups.length;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2000);
  };

  const startEdit = (id: string, field: 'title' | 'summary', value: string) => {
    setEditingId(id);
    setEditField(field);
    setEditValue(value);
  };

  const saveEdit = () => {
    if (editingId && editField) {
      onUpdateNote(editingId, { [editField]: editValue });
    }
    setEditingId(null);
    setEditField(null);
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text).then(() => showToast('已复制'));
  };

  const handleDelete = (id: string) => {
    onDeleteNote(id);
    setDeleteConfirm(null);
    showToast('笔记已删除');
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const toggleQA = (id: string) => {
    setExpandedQA(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const switchSession = (key: string | null) => {
    setActiveSession(key);
    setViewMode(key ? 'single' : 'all');
  };

  if (!open) return null;

  // Determine which groups to display
  const displayed = viewMode === 'single' && activeSession
    ? groups.filter(g => g.key === activeSession)
    : groups;

  return (
    <div className="notes-panel">
      {/* Header */}
      <div className="notes-panel-header">
        <div className="notes-panel-title-area">
          <span className="notes-panel-icon">📚</span>
          <h3>学习笔记</h3>
          <span className="notes-panel-count">{notes.length}</span>
        </div>
        <div className="notes-panel-header-actions">
          {notes.length > 0 && (
            <button className="notes-panel-action-btn" onClick={() => onExport([])} title="导出全部">
              📥
            </button>
          )}
          <button className="notes-panel-action-btn" onClick={onClose} title="关闭">&times;</button>
        </div>
      </div>

      {/* Session shelf tabs */}
      {totalSessions > 0 && (
        <div className="shelf-tabs">
          <button
            className={`shelf-tab ${viewMode === 'all' ? 'active' : ''}`}
            onClick={() => switchSession(null)}
          >
            全部书架
          </button>
          {groups.map(g => (
            <button
              key={g.key}
              className={`shelf-tab ${viewMode === 'single' && activeSession === g.key ? 'active' : ''}`}
              onClick={() => switchSession(g.key)}
              style={{
                '--shelf-tab-accent': stringColor(g.key),
              } as React.CSSProperties}
            >
              {g.label}
            </button>
          ))}
        </div>
      )}

      {/* Body */}
      <div className="notes-panel-body">
        {notes.length === 0 ? (
          <div className="notes-empty">
            <div className="notes-empty-icon">📚</div>
            <div>暂无笔记</div>
            <div className="notes-empty-hint">
              启用笔记模式，运行 AI 命令后自动生成笔记
            </div>
          </div>
        ) : displayed.length === 0 ? (
          <div className="notes-empty">
            <div className="notes-empty-hint">该书架暂无笔记</div>
          </div>
        ) : (
          <div className="bookshelf-container">
            {displayed.map(g => {
              const accentColor = stringColor(g.key);
              const isCollapsed = collapsedGroups.has(g.key);
              return (
                <div className={`bookshelf ${isCollapsed ? 'collapsed' : ''}`} key={g.key}>
                  {/* Shelf plank / header */}
                  <div className="shelf-plank" onClick={() => toggleGroup(g.key)}>
                    <div className="shelf-plank-label" style={{ '--shelf-accent': accentColor } as React.CSSProperties}>
                      <span className="shelf-plank-name">{g.label}</span>
                      <span className="shelf-plank-count">{g.notes.length}</span>
                    </div>
                    <div className="shelf-plank-divider" />
                    <span className={`shelf-plank-chevron ${isCollapsed ? 'collapsed' : ''}`} />
                  </div>

                  {/* Books */}
                  {!isCollapsed && (
                    <div className="shelf-books">
                      {g.notes.map((note) => (
                        <div
                          className={`book-card ${expandedQA.has(note.id) ? 'expanded' : ''}`}
                          key={note.id}
                          style={{ '--book-accent': accentColor } as React.CSSProperties}
                        >
                          {/* Book top row: spine + content */}
                          <div className="book-inner">
                            {/* Colored spine indicator */}
                            <div className="book-spine" />

                            {/* Book body */}
                            <div className="book-body">
                              {/* Title row */}
                              <div className="book-header">
                                {editingId === note.id && editField === 'title' ? (
                                  <input
                                    className="book-title-input"
                                    value={editValue}
                                    onChange={e => setEditValue(e.target.value)}
                                    onBlur={saveEdit}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') saveEdit();
                                      if (e.key === 'Escape') setEditingId(null);
                                    }}
                                    autoFocus
                                  />
                                ) : (
                                  <span
                                    className="book-title"
                                    onClick={() => startEdit(note.id, 'title', note.title)}
                                  >
                                    {note.title || '未命名笔记'}
                                  </span>
                                )}
                                <span className="book-time">{formatTime(note.createdAt)}</span>
                              </div>

                              {/* Summary */}
                              {editingId === note.id && editField === 'summary' ? (
                                <textarea
                                  className="book-summary-edit"
                                  value={editValue}
                                  onChange={e => setEditValue(e.target.value)}
                                  onBlur={saveEdit}
                                  onKeyDown={e => {
                                    if (e.key === 'Escape') setEditingId(null);
                                  }}
                                  autoFocus
                                />
                              ) : (
                                <div
                                  className="book-summary"
                                  onClick={() => startEdit(note.id, 'summary', note.summary)}
                                >
                                  {note.summary || '暂无摘要'}
                                </div>
                              )}

                              {/* Tags */}
                              {note.tags && note.tags.length > 0 && (
                                <div className="book-tags">
                                  {note.tags.map(tag => (
                                    <span className="book-tag" key={tag}>{tag}</span>
                                  ))}
                                </div>
                              )}

                              {/* Q&A toggle */}
                              <button
                                className="book-qa-toggle"
                                onClick={() => toggleQA(note.id)}
                              >
                                <span className="qa-toggle-icon">{expandedQA.has(note.id) ? '▲' : '▼'}</span>
                                <span className="qa-toggle-text">
                                  {expandedQA.has(note.id) ? '收起问答' : `查看问答 · ${note.question.slice(0, 20)}${note.question.length > 20 ? '...' : ''}`}
                                </span>
                              </button>

                              {/* Q&A content */}
                              {expandedQA.has(note.id) && (
                                <div className="book-qa-shelf">
                                  <div className="book-qa-card book-qa-question">
                                    <div className="qa-card-label">
                                      <span className="qa-label-icon">Q</span>
                                      <span>问题</span>
                                    </div>
                                    <div className="qa-card-body">{note.question}</div>
                                  </div>
                                  <div className="book-qa-card book-qa-answer">
                                    <div className="qa-card-label">
                                      <span className="qa-label-icon">A</span>
                                      <span>回答 ({note.answer.length} 字)</span>
                                    </div>
                                    <div className="qa-card-body">{note.answer}</div>
                                  </div>
                                </div>
                              )}

                              {/* Actions */}
                              <div className="book-actions">
                                <button
                                  className="book-action"
                                  onClick={() => startEdit(note.id, 'summary', note.summary)}
                                  title="编辑摘要"
                                >
                                  ✏️
                                </button>
                                <button
                                  className="book-action"
                                  onClick={() => handleCopy(note.summary)}
                                  title="复制摘要"
                                >
                                  📋
                                </button>
                                <button
                                  className="book-action"
                                  onClick={() => onExport([note.id])}
                                  title="导出"
                                >
                                  📥
                                </button>
                                {deleteConfirm === note.id ? (
                                  <>
                                    <button
                                      className="book-action book-action-danger"
                                      onClick={() => handleDelete(note.id)}
                                    >
                                      确认
                                    </button>
                                    <button
                                      className="book-action"
                                      onClick={() => setDeleteConfirm(null)}
                                    >
                                      取消
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    className="book-action book-action-danger"
                                    onClick={() => setDeleteConfirm(note.id)}
                                    title="删除"
                                  >
                                    🗑️
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {toast && <div className="note-panel-toast">{toast}</div>}
    </div>
  );
}

export default NotesPanel;
