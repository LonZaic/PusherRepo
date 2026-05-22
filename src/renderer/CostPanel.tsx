import React, { useEffect, useState, useMemo, useCallback } from 'react';

interface SessionTokenEntry {
  id: string;
  tool: string;
  toolName: string;
  title: string;
  question: string;
  projectPath: string;
  cwd: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  costCny: number;
  model: string;
  provider: string;
}

interface CostPanelProps {
  open: boolean;
  onClose: () => void;
  onJump: (tool: string, id: string, cwd: string) => void;
}

function fmt(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return String(n);
}

const TOOL_LABELS: Record<string, string> = { cc: 'CC', codex: 'CX', reasonix: 'RX' };
const TOOL_NAMES: Record<string, string> = { cc: 'Claude Code', codex: 'Codex', reasonix: 'Reasonix' };

function CostPanel({ open, onClose, onJump }: CostPanelProps) {
  const [sessions, setSessions] = useState<SessionTokenEntry[]>([]);
  const [filter, setFilter] = useState('');
  const [activeTab, setActiveTab] = useState<'summary' | 'sessions'>('summary');

  useEffect(() => {
    if (!open) return;
    window.electronAPI.getAllSessionTokens().then((data) => {
      data.sort((a: SessionTokenEntry, b: SessionTokenEntry) => b.totalTokens - a.totalTokens);
      setSessions(data || []);
    }).catch(() => {});
  }, [open]);

  const filtered = useMemo(() => {
    if (!filter.trim()) return sessions;
    const q = filter.toLowerCase();
    return sessions.filter(s =>
      (s.question || s.title).toLowerCase().includes(q) ||
      s.tool.toLowerCase().includes(q) ||
      (s.model || '').toLowerCase().includes(q)
    );
  }, [sessions, filter]);

  // Aggregate by tool
  const byTool = useMemo(() => {
    const agg: Record<string, { totalTokens: number; totalCostCny: number; count: number }> = {};
    for (const s of sessions) {
      if (!agg[s.tool]) agg[s.tool] = { totalTokens: 0, totalCostCny: 0, count: 0 };
      agg[s.tool].totalTokens += s.totalTokens;
      agg[s.tool].totalCostCny += s.costCny;
      agg[s.tool].count++;
    }
    return agg;
  }, [sessions]);

  const grandTotal = useMemo(() => sessions.reduce((a, s) => a + s.totalTokens, 0), [sessions]);
  const grandCost = useMemo(() => sessions.reduce((a, s) => a + s.costCny, 0), [sessions]);

  const handleJump = useCallback((s: SessionTokenEntry) => {
    onJump(s.tool, s.id, s.cwd || s.projectPath || '');
    onClose();
  }, [onJump, onClose]);

  const toolOrder = ['cc', 'codex', 'reasonix'].filter(t => byTool[t]);

  if (!open) return null;

  return (
    <div className="cost-overlay" onClick={onClose}>
      <div className="cost-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="cost-header">
          <span className="cost-title">Cost</span>
          <button className="cost-close" onClick={onClose}>x</button>
        </div>

        {/* Tabs */}
        <div className="cost-tabs">
          <button
            className={`cost-tab ${activeTab === 'summary' ? 'active' : ''}`}
            onClick={() => setActiveTab('summary')}
          >
            Summary
          </button>
          <button
            className={`cost-tab ${activeTab === 'sessions' ? 'active' : ''}`}
            onClick={() => setActiveTab('sessions')}
          >
            Sessions ({sessions.length})
          </button>
        </div>

        <div className="cost-body">
          {activeTab === 'summary' && (
            <div className="cost-summary">
              {/* Tool cards */}
              <div className="cost-tool-cards">
                {toolOrder.map((tool) => (
                  <div key={tool} className={`cost-tool-card ${tool}`}>
                    <div className="cost-tool-card-label">{TOOL_LABELS[tool]}</div>
                    <div className="cost-tool-card-name">{TOOL_NAMES[tool]}</div>
                    <div className="cost-tool-card-stats">
                      <span>{byTool[tool].count} sessions</span>
                      <span>{fmt(byTool[tool].totalTokens)} tokens</span>
                      <span className="cost-tool-card-cost">¥{byTool[tool].totalCostCny.toFixed(2)}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Grand total */}
              <div className="cost-grand-total">
                <span>{sessions.length} sessions total</span>
                <span>{fmt(grandTotal)} tokens</span>
                <span className="cost-grand-cost">¥{grandCost.toFixed(2)}</span>
              </div>
            </div>
          )}

          {activeTab === 'sessions' && (
            <div className="cost-sessions">
              <div className="cost-search">
                <input
                  type="text"
                  placeholder="Filter sessions..."
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="cost-search-input"
                />
                {filter && <span className="cost-search-count">{filtered.length} of {sessions.length}</span>}
              </div>
              <div className="cost-session-list">
                <div className="cost-session-header">
                  <span>#</span>
                  <span>Question</span>
                  <span>Tokens</span>
                  <span>Cost</span>
                  <span></span>
                </div>
                {filtered.map((s, i) => (
                  <div key={s.id} className="cost-session-row" title={`${s.question || s.title}\n${s.model || ''}\n${s.cwd || s.projectPath || ''}`}>
                    <span className={`cost-session-tool ${s.tool}`}>{TOOL_LABELS[s.tool] || s.tool}</span>
                    <span className="cost-session-label">{s.question ? s.question.slice(0, 10) : s.title.slice(0, 10)}</span>
                    <span className="cost-session-tokens">{s.totalTokens > 0 ? fmt(s.totalTokens) : '-'}</span>
                    <span className="cost-session-cost">{s.costCny > 0 ? `¥${s.costCny.toFixed(2)}` : '-'}</span>
                    <button className="cost-jump-btn" onClick={() => handleJump(s)}>&gt;</button>
                  </div>
                ))}
                {filtered.length === 0 && (
                  <div className="cost-empty">No sessions found</div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default CostPanel;
