import React, { useState, useMemo, useCallback } from 'react';

interface MemoryTravelPanelProps {
  open: boolean;
  memories: MemoryEntry[];
  notes: LearningNote[];
  projectCwd: string;
  apiConfig: APIConfig | null;
  projectName: string;
  tabProjects: string[];
  onClose: () => void;
  onUpdateMemory: (memoryId: string, updates: Partial<MemoryEntry>) => void;
  onDeleteMemory: (memoryId: string) => void;
  onRefreshMemories: () => void;
  onInjectToCli: (params: { cli: string; memories: MemoryEntry[]; conversationId: string | null }) => void;
}

const CLI_OPTIONS = [
  { key: 'cc', label: 'Claude Code', color: '#89b4fa' },
  { key: 'codex', label: 'Codex CLI', color: '#f9e2af' },
  { key: 'reasonix', label: 'Reasonix', color: '#cba6f7' },
];

const TYPE_LABELS: Record<string, string> = {
  task_state: 'Task',
  design_decision: 'Decision',
  truth_source: 'Truth',
  user_preference: 'Preference',
};

const TYPE_ORDER: Record<string, number> = {
  task_state: 0,
  design_decision: 1,
  truth_source: 2,
  user_preference: 3,
};

const CONFIDENCE_LABELS: Record<string, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
}

function MemoryTravelPanel({
  open, memories, notes, projectCwd, apiConfig, projectName, tabProjects,
  onClose, onUpdateMemory, onDeleteMemory, onRefreshMemories, onInjectToCli,
}: MemoryTravelPanelProps) {
  const [autoCollect, setAutoCollect] = useState(() => {
    try { return localStorage.getItem('memory-autocollect') === 'true'; }
    catch { return false; }
  });

  const [tab, setTab] = useState<'travel' | 'library'>('travel');

  // Travel state
  const [selectedProject, setSelectedProject] = useState('');
  const [selectedMemories, setSelectedMemories] = useState<Set<string>>(new Set());
  const [targetCli, setTargetCli] = useState('cc');
  const [targetConvType, setTargetConvType] = useState<'new' | 'existing'>('new');
  const [targetConvId, setTargetConvId] = useState('');
  const [travelStatus, setTravelStatus] = useState('');

  // Library state
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [showSuperseded, setShowSuperseded] = useState(false);

  // Transfer history
  const [transferLog, setTransferLog] = useState<{ time: string; from: string; to: string; count: number }[]>([]);

  const activeMemories = useMemo(() =>
    memories.filter(m => m.status !== 'superseded'),
  [memories]);

  const projects = useMemo(() => {
    const set = new Set<string>();
    for (const m of activeMemories) { if (m.project) set.add(m.project); }
    for (const p of tabProjects) { if (p) set.add(p); }
    return Array.from(set).sort();
  }, [activeMemories, tabProjects]);

  const projectMemories = useMemo(() =>
    selectedProject
      ? activeMemories.filter(m => m.project === selectedProject)
      : activeMemories,
  [activeMemories, selectedProject]);

  const filteredLibrary = useMemo(() => {
    let list = showSuperseded ? memories : memories.filter(m => m.status !== 'superseded');
    if (typeFilter) list = list.filter(m => m.type === typeFilter);
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(m =>
        m.content.toLowerCase().includes(q) ||
        (m.tags || []).some(t => t.toLowerCase().includes(q)) ||
        (m.project || '').toLowerCase().includes(q)
      );
    }
    return list.sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || b.importance - a.importance);
  }, [memories, typeFilter, searchQuery, showSuperseded]);

  const toggleAutoCollect = useCallback(() => {
    setAutoCollect(v => {
      const next = !v;
      localStorage.setItem('memory-autocollect', String(next));
      return next;
    });
  }, []);

  const toggleMemorySelection = useCallback((id: string) => {
    setSelectedMemories(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const selectAllProjectMemories = useCallback(() => {
    setSelectedMemories(new Set(projectMemories.map(m => m.id)));
  }, [projectMemories]);

  const deselectAll = useCallback(() => {
    setSelectedMemories(new Set());
  }, []);

  const handleTransfer = useCallback(() => {
    const toTransfer = memories.filter(m => selectedMemories.has(m.id));
    if (toTransfer.length === 0) {
      setTravelStatus('Select memories to transfer');
      return;
    }
    const cliName = CLI_OPTIONS.find(c => c.key === targetCli)?.label || targetCli;
    const convDesc = targetConvType === 'new' ? `new ${cliName} session` : `${cliName} session ${targetConvId}`;
    onInjectToCli({
      cli: targetCli,
      memories: toTransfer,
      conversationId: targetConvType === 'new' ? null : targetConvId,
    });
    setTravelStatus(`Transferred ${toTransfer.length} memories to ${convDesc}`);
    setTransferLog(prev => [{
      time: new Date().toLocaleTimeString('zh-CN'),
      from: selectedProject || 'All projects',
      to: convDesc,
      count: toTransfer.length,
    }, ...prev.slice(0, 9)]);
    setSelectedMemories(new Set());
  }, [memories, selectedMemories, targetCli, targetConvType, targetConvId, selectedProject, onInjectToCli]);

  // Library editing
  const startEdit = (id: string, value: string) => { setEditingId(id); setEditValue(value); };
  const saveEdit = () => {
    if (editingId) onUpdateMemory(editingId, { content: editValue, status: 'user_modified' });
    setEditingId(null);
  };
  const handleDelete = (id: string) => { onDeleteMemory(id); setDeleteConfirm(null); };
  const handleSupersede = (id: string) => onUpdateMemory(id, { status: 'superseded' });
  const handleRestore = (id: string) => onUpdateMemory(id, { status: 'active' });

  if (!open) return null;

  const selectedCount = selectedMemories.size;

  return (
    <div className="mt-panel">
      {/* ---- Header ---- */}
      <div className="mt-header">
        <div className="mt-header-left">
          <h3 className="mt-title">Memory Travel</h3>
          <button
            className={`mt-autocollect ${autoCollect ? 'on' : ''}`}
            onClick={toggleAutoCollect}
            title={autoCollect ? 'Auto-collect: ON' : 'Auto-collect: OFF'}
          >
            <span className="mt-autocollect-dot" />
            <span className="mt-autocollect-label">{autoCollect ? 'Collecting' : 'Paused'}</span>
          </button>
          {autoCollect && <span className="mt-autocollect-indicator">Active</span>}
        </div>
        <div className="mt-header-right">
          <button className="mt-icon-btn" onClick={onRefreshMemories} title="Refresh">&#x21bb;</button>
          <button className="mt-icon-btn" onClick={onClose} title="Close">&times;</button>
        </div>
      </div>

      {/* ---- Tabs ---- */}
      <div className="mt-tabs">
        <button className={`mt-tab ${tab === 'travel' ? 'active' : ''}`} onClick={() => setTab('travel')}>
          Transfer
        </button>
        <button className={`mt-tab ${tab === 'library' ? 'active' : ''}`} onClick={() => setTab('library')}>
          Library
          {activeMemories.length > 0 && <span className="mt-tab-badge">{activeMemories.length}</span>}
        </button>
      </div>

      {/* ---- Body ---- */}
      <div className="mt-body">
        {/* ========== TRANSFER TAB ========== */}
        {tab === 'travel' && (
          <div className="mt-travel">
            {/* Left: Source */}
            <div className="mt-travel-source">
              <div className="mt-travel-topbar">
                <select
                  className="mt-select"
                  value={selectedProject}
                  onChange={e => { setSelectedProject(e.target.value); setSelectedMemories(new Set()); }}
                >
                  <option value="">All projects ({activeMemories.length})</option>
                  {projects.map(p => (
                    <option key={p} value={p}>{p} ({activeMemories.filter(m => m.project === p).length})</option>
                  ))}
                </select>
                <button className="mt-text-btn" onClick={selectAllProjectMemories}>Select all</button>
                <button className="mt-text-btn" onClick={deselectAll}>Clear</button>
                {selectedCount > 0 && <span className="mt-selected-badge">{selectedCount} selected</span>}
              </div>

              <div className="mt-travel-list">
                {projectMemories.length === 0 ? (
                  <div className="mt-empty">
                    <p>No memories yet.</p>
                    <p className="mt-empty-hint">Enable auto-collect and run AI commands to automatically build project memory.</p>
                  </div>
                ) : (
                  projectMemories.map(m => (
                    <div
                      key={m.id}
                      className={`mt-memory-row ${selectedMemories.has(m.id) ? 'selected' : ''}`}
                      onClick={() => toggleMemorySelection(m.id)}
                    >
                      <span className="mt-checkbox">{selectedMemories.has(m.id) ? '■' : '□'}</span>
                      <span className={`mt-type-tag mt-type-${m.type}`}>{TYPE_LABELS[m.type] || m.type}</span>
                      <span className="mt-memory-text">{m.content.slice(0, 80)}{m.content.length > 80 ? '...' : ''}</span>
                      <span className="mt-importance">{Array.from({ length: m.importance }, () => '■').join('')}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Middle: Arrow */}
            <div className="mt-travel-arrow-col">
              <div className="mt-arrow-label">TRANSFER</div>
              <div className="mt-arrow-icon">&rarr;</div>
              <div className="mt-arrow-count">{selectedCount > 0 ? `${selectedCount}` : ''}</div>
            </div>

            {/* Right: Target */}
            <div className="mt-travel-target">
              <div className="mt-target-section">
                <label className="mt-section-label">Destination CLI</label>
                <div className="mt-cli-btns">
                  {CLI_OPTIONS.map(cli => (
                    <button
                      key={cli.key}
                      className={`mt-cli-btn ${targetCli === cli.key ? 'active' : ''}`}
                      style={targetCli === cli.key ? { borderColor: cli.color, color: cli.color } : {}}
                      onClick={() => setTargetCli(cli.key)}
                    >
                      {cli.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-target-section">
                <label className="mt-section-label">Conversation</label>
                <div className="mt-radio-group">
                  <label className={`mt-radio ${targetConvType === 'new' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="convType"
                      checked={targetConvType === 'new'}
                      onChange={() => setTargetConvType('new')}
                    />
                    <div className="mt-radio-body">
                      <span className="mt-radio-title">New session</span>
                      <span className="mt-radio-desc">Inject into config files, picked up by next CLI session</span>
                    </div>
                  </label>
                  <label className={`mt-radio ${targetConvType === 'existing' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="convType"
                      checked={targetConvType === 'existing'}
                      onChange={() => setTargetConvType('existing')}
                    />
                    <div className="mt-radio-body">
                      <span className="mt-radio-title">Existing session</span>
                      <span className="mt-radio-desc">Inject into an active conversation's context</span>
                    </div>
                  </label>
                </div>
                {targetConvType === 'existing' && (
                  <input
                    className="mt-input"
                    placeholder="Paste Session ID..."
                    value={targetConvId}
                    onChange={e => setTargetConvId(e.target.value)}
                  />
                )}
              </div>

              <button
                className="mt-primary-btn"
                disabled={selectedCount === 0}
                onClick={handleTransfer}
              >
                Transfer {selectedCount > 0 ? `(${selectedCount})` : ''}
              </button>

              {travelStatus && <div className="mt-status-msg">{travelStatus}</div>}

              {transferLog.length > 0 && (
                <div className="mt-log">
                  <div className="mt-log-header">Recent transfers</div>
                  {transferLog.map((log, i) => (
                    <div key={i} className="mt-log-row">
                      <span className="mt-log-time">{log.time}</span>
                      <span className="mt-log-path">{log.from} &rarr; {log.to}</span>
                      <span className="mt-log-count">x{log.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========== LIBRARY TAB ========== */}
        {tab === 'library' && (
          <div className="mt-library">
            <div className="mt-library-toolbar">
              <input
                className="mt-input mt-search-input"
                placeholder="Search memories..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
              <select className="mt-select" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
                <option value="">All types</option>
                <option value="task_state">Task</option>
                <option value="design_decision">Decision</option>
                <option value="truth_source">Truth</option>
                <option value="user_preference">Preference</option>
              </select>
              <label className="mt-checkbox-label">
                <input type="checkbox" checked={showSuperseded} onChange={e => setShowSuperseded(e.target.checked)} />
                Show archived
              </label>
            </div>

            <div className="mt-library-list">
              {filteredLibrary.length === 0 ? (
                <div className="mt-empty">No matching memories</div>
              ) : (
                filteredLibrary.map(m => {
                  const isActive = m.status === 'active' || m.status === 'user_modified';
                  return (
                    <div
                      key={m.id}
                      className={`mt-card ${!isActive ? 'archived' : ''} ${m.status === 'user_modified' ? 'edited' : ''}`}
                    >
                      <div className="mt-card-bar">
                        <span className={`mt-type-tag mt-type-${m.type}`}>{TYPE_LABELS[m.type] || m.type}</span>
                        <span className={`mt-confidence mt-conf-${m.confidence}`}>{CONFIDENCE_LABELS[m.confidence]}</span>
                        {m.status === 'user_modified' && <span className="mt-edited-tag">Edited</span>}
                        <span className="mt-importance-stars">
                          {Array.from({ length: m.importance }, (_, i) => (
                            <span key={i} className="mt-star">&#9733;</span>
                          ))}
                        </span>
                      </div>

                      {editingId === m.id ? (
                        <textarea
                          className="mt-edit-area"
                          value={editValue}
                          onChange={e => setEditValue(e.target.value)}
                          onBlur={saveEdit}
                          onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) saveEdit(); if (e.key === 'Escape') setEditingId(null); }}
                          autoFocus
                        />
                      ) : (
                        <div className="mt-card-content" onClick={() => startEdit(m.id, m.content)}>
                          {m.content}
                        </div>
                      )}

                      <div className="mt-card-footer">
                        <div className="mt-card-meta">
                          {m.project && <span className="mt-meta-tag mt-meta-project">{m.project}</span>}
                          {(m.tags || []).map(t => <span key={t} className="mt-meta-tag">{t}</span>)}
                          <span className="mt-meta-time">{formatDate(m.updatedAt)}</span>
                        </div>

                        <div className="mt-card-actions">
                          {isActive ? (
                            <>
                              <button className="mt-text-btn" onClick={() => startEdit(m.id, m.content)}>Edit</button>
                              <button className="mt-text-btn" onClick={() => handleSupersede(m.id)}>Archive</button>
                              {deleteConfirm === m.id ? (
                                <>
                                  <button className="mt-text-btn mt-danger" onClick={() => handleDelete(m.id)}>Confirm</button>
                                  <button className="mt-text-btn" onClick={() => setDeleteConfirm(null)}>Cancel</button>
                                </>
                              ) : (
                                <button className="mt-text-btn mt-danger" onClick={() => setDeleteConfirm(m.id)}>Delete</button>
                              )}
                            </>
                          ) : (
                            <button className="mt-text-btn mt-restore" onClick={() => handleRestore(m.id)}>Restore</button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default MemoryTravelPanel;
