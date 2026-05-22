import React, { useState, useMemo, useCallback } from 'react';

interface DiffLine {
  type: 'add' | 'modify' | 'delete' | 'unchanged';
  lineNum: number;
  oldText?: string;
  newText: string;
}

interface MemorySidebarProps {
  open: boolean;
  memoryMode: boolean;
  memoryDocs: MemoryDoc[];
  currentProjectName: string;
  onClose: () => void;
  onToggleMemoryMode: () => void;
  onSaveDoc: (docId: string, content: string) => void;
  onTransferDoc: (docId: string, cli: string, conversationId: string | null) => void;
  historicalSessions: { id: string; tool: string; title: string }[];
}

const CLI_OPTIONS = [
  { key: 'cc', label: 'Claude Code' },
  { key: 'codex', label: 'Codex CLI' },
  { key: 'reasonix', label: 'Reasonix' },
];

function formatTime(ts: number): string {
  try { return new Date(ts).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
}

function MemorySidebar({
  open, memoryMode, memoryDocs, currentProjectName,
  onClose, onToggleMemoryMode, onSaveDoc, onTransferDoc,
  historicalSessions,
}: MemorySidebarProps) {
  const [viewDocId, setViewDocId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [hasEdited, setHasEdited] = useState(false);
  const [showLiveView, setShowLiveView] = useState(true);

  // Transfer state
  const [srcDocId, setSrcDocId] = useState('');
  const [targetCli, setTargetCli] = useState('cc');
  const [targetConvType, setTargetConvType] = useState<'new' | 'existing'>('new');
  const [targetConvId, setTargetConvId] = useState('');
  const [transferMsg, setTransferMsg] = useState('');

  const activeDoc = useMemo(() => memoryDocs.find(d => d.id === viewDocId) || null, [memoryDocs, viewDocId]);

  const filteredSessions = useMemo(() =>
    historicalSessions.filter(s => s.tool === targetCli),
  [historicalSessions, targetCli]);

  // Parse content into diff lines for 随看模式
  const diffLines = useMemo((): DiffLine[] => {
    if (!activeDoc) return [];
    const lines = activeDoc.content.split('\n');
    return lines.map((text, i) => ({
      type: 'unchanged' as const,
      lineNum: i + 1,
      newText: text,
    }));
  }, [activeDoc]);

  const openDoc = useCallback((doc: MemoryDoc) => {
    setViewDocId(doc.id);
    setEditContent(doc.content);
    setHasEdited(false);
  }, []);

  const backToList = useCallback(() => {
    setViewDocId(null);
    setEditContent('');
    setHasEdited(false);
  }, []);

  const handleEdit = useCallback((val: string) => {
    setEditContent(val);
    setHasEdited(val !== (activeDoc?.content || ''));
  }, [activeDoc]);

  const handleSave = useCallback(() => {
    if (!viewDocId || !hasEdited) return;
    onSaveDoc(viewDocId, editContent);
    setHasEdited(false);
  }, [viewDocId, editContent, hasEdited, onSaveDoc]);

  const handleAcceptDiff = useCallback(() => {
    if (!activeDoc) return;
    // Accept: write AI content as-is, clear diffs
    onSaveDoc(activeDoc.id, activeDoc.content);
  }, [activeDoc, onSaveDoc]);

  const handleRejectDiff = useCallback(() => {
    if (!activeDoc) return;
    // Reject: revert to pre-AI state
    // For now, no-op — we'd need previous content snapshot
    setHasEdited(false);
    setEditContent(activeDoc.content);
  }, [activeDoc]);

  const handleTransfer = useCallback(() => {
    if (!srcDocId) return;
    const convId = targetConvType === 'new' ? null : targetConvId;
    onTransferDoc(srcDocId, targetCli, convId);
    const srcDoc = memoryDocs.find(d => d.id === srcDocId);
    const cliLabel = CLI_OPTIONS.find(c => c.key === targetCli)?.label || targetCli;
    const destLabel = targetConvType === 'new' ? `新${cliLabel}对话` : `${cliLabel}对话 ${targetConvId}`;
    setTransferMsg(`已将 "${srcDoc?.name || srcDocId}" 传输至 ${destLabel}`);
    setTimeout(() => setTransferMsg(''), 2500);
  }, [srcDocId, targetCli, targetConvType, targetConvId, memoryDocs, onTransferDoc]);

  if (!open) return null;

  return (
    <div className="ms-sidebar" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="ms-header">
          <h3 className="ms-title">MemoryTravel</h3>
          <button className="ms-close" onClick={onClose}>×</button>
        </div>

        <div className="ms-body">
          {/* ======================== DOC VIEWER MODE ======================== */}
          {viewDocId && activeDoc ? (
            <div className="ms-doc-viewer">
              <div className="ms-doc-toolbar">
                <button className="ms-back-btn" onClick={backToList}>← 返回</button>
                <div className="ms-doc-toolbar-right">
                  <label className="ms-live-toggle">
                    <input
                      type="checkbox"
                      checked={showLiveView}
                      onChange={e => setShowLiveView(e.target.checked)}
                    />
                    <span>随看</span>
                  </label>
                  <button
                    className={`ms-save-btn ${hasEdited ? 'active' : ''}`}
                    disabled={!hasEdited}
                    onClick={handleSave}
                  >保存</button>
                </div>
              </div>

              <div className="ms-doc-meta">
                <span className="ms-doc-name">{activeDoc.name}</span>
                <span className="ms-doc-project">{activeDoc.projectName || '通用对话'}</span>
                <span className="ms-doc-time">{formatTime(activeDoc.updatedAt)}</span>
              </div>

              {/* Diff legend */}
              {showLiveView && (
                <div className="ms-diff-legend">
                  <span className="ms-legend-add">新增</span>
                  <span className="ms-legend-mod">修改</span>
                  <span className="ms-legend-del">删除</span>
                </div>
              )}

              {/* Content area */}
              <textarea
                className="ms-doc-editor"
                value={hasEdited ? editContent : activeDoc.content}
                onChange={e => handleEdit(e.target.value)}
                spellCheck={false}
              />

              {/* Diff overlay for live view */}
              {showLiveView && (
                <div className="ms-diff-actions">
                  <button className="ms-accept-btn" onClick={handleAcceptDiff}>同意</button>
                  <button className="ms-reject-btn" onClick={handleRejectDiff}>撤销</button>
                </div>
              )}
            </div>
          ) : (
            /* ======================== LIST + TRANSFER MODE ======================== */
            <div className="ms-main-view">
              {/* ---- Upper: Memory Documents ---- */}
              <div className="ms-section">
                <div className="ms-section-header">
                  <span className="ms-section-title">记忆文档</span>
                  <span className="ms-section-count">{memoryDocs.length}</span>
                </div>

                <div className="ms-doc-list">
                  {memoryDocs.length === 0 ? (
                    <div className="ms-empty">
                      {memoryMode
                        ? '等待对话开始...'
                        : '记忆模式未开启'}
                    </div>
                  ) : (
                    memoryDocs.map(doc => (
                      <div
                        key={doc.id}
                        className="ms-doc-row"
                        onClick={() => openDoc(doc)}
                      >
                        <div className="ms-doc-row-info">
                          <span className="ms-doc-row-name">{doc.name}</span>
                          <span className="ms-doc-row-meta">
                            {doc.projectName && <span className="ms-tag">{doc.projectName}</span>}
                            <span className="ms-time">{formatTime(doc.updatedAt)}</span>
                          </span>
                        </div>
                        <span className="ms-doc-row-arrow">›</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* ---- Divider ---- */}
              <div className="ms-divider" />

              {/* ---- Lower: Transfer ---- */}
              <div className="ms-section">
                <div className="ms-section-header">
                  <span className="ms-section-title">传输</span>
                </div>

                {/* Source doc selector */}
                <div className="ms-transfer-row">
                  <label className="ms-transfer-label">将记忆文档传输到...</label>
                  <select
                    className="ms-select"
                    value={srcDocId}
                    onChange={e => setSrcDocId(e.target.value)}
                  >
                    <option value="">选择文档</option>
                    {memoryDocs.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>

                {/* Target CLI */}
                <div className="ms-transfer-row">
                  <label className="ms-transfer-label">目的 CLI</label>
                  <div className="ms-cli-btns">
                    {CLI_OPTIONS.map(c => (
                      <button
                        key={c.key}
                        className={`ms-cli-btn ${targetCli === c.key ? 'active' : ''}`}
                        onClick={() => setTargetCli(c.key)}
                      >{c.label}</button>
                    ))}
                  </div>
                </div>

                {/* New / Existing */}
                <div className="ms-transfer-row">
                  <label className="ms-transfer-label">对话类型</label>
                  <div className="ms-conv-type">
                    <button
                      className={`ms-conv-btn ${targetConvType === 'new' ? 'active' : ''}`}
                      onClick={() => setTargetConvType('new')}
                    >新对话</button>
                    <button
                      className={`ms-conv-btn ${targetConvType === 'existing' ? 'active' : ''}`}
                      onClick={() => setTargetConvType('existing')}
                    >历史对话</button>
                  </div>
                </div>

                {/* Historical session selector */}
                {targetConvType === 'existing' && (
                  <div className="ms-transfer-row">
                    <label className="ms-transfer-label">选择历史对话</label>
                    <select
                      className="ms-select"
                      value={targetConvId}
                      onChange={e => setTargetConvId(e.target.value)}
                    >
                      <option value="">选择对话...</option>
                      {filteredSessions.map(s => (
                        <option key={s.id} value={s.id}>{s.title}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Transfer button */}
                <button
                  className={`ms-transfer-btn ${srcDocId ? 'active' : ''}`}
                  disabled={!srcDocId}
                  onClick={handleTransfer}
                >传输</button>

                {transferMsg && <div className="ms-transfer-msg">{transferMsg}</div>}
              </div>
            </div>
          )}
        </div>
      </div>
  );
}

export type { DiffLine };
export default MemorySidebar;
