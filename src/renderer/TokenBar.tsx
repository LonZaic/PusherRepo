import React, { useEffect, useState, useRef } from 'react';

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

interface TokenBarProps {
  projectPath: string | null;
  cwd: string;
  activeTabId: string;
}

function fmt(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
}

const TOOL_ICONS: Record<string, string> = { cc: '\u{1F916}', codex: '\u{1F4BB}', reasonix: '\u{1F9E0}' };
const TOOL_CLASSES: Record<string, string> = { cc: 'cc', codex: 'codex', reasonix: 'reasonix' };

function TokenBar({ projectPath, cwd, activeTabId }: TokenBarProps) {
  const [allSessions, setAllSessions] = useState<SessionTokenEntry[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [filterTool, setFilterTool] = useState<string | null>(null);
  const fetchRef = useRef(0);

  useEffect(() => {
    const dir = projectPath || cwd;
    if (!dir) { setAllSessions([]); return; }

    const reqId = ++fetchRef.current;

    window.electronAPI.getAllSessionTokens().then((data) => {
      if (reqId !== fetchRef.current) return;
      // Filter sessions matching current project
      const dirLower = dir.toLowerCase().replace(/\\/g, '/');
      const matching = data.filter((s) => {
        const p = (s.projectPath || s.cwd || '').toLowerCase().replace(/\\/g, '/');
        return p.startsWith(dirLower) || dirLower.startsWith(p) || p === dirLower;
      });
      // Sort by totalTokens desc
      matching.sort((a, b) => b.totalTokens - a.totalTokens);
      setAllSessions(matching);
    }).catch(() => {});
  }, [projectPath, cwd, activeTabId]);

  if (allSessions.length === 0) return null;

  // Aggregate by tool
  const byTool: Record<string, { totalTokens: number; totalCostCny: number; count: number }> = {};
  for (const s of allSessions) {
    if (!byTool[s.tool]) byTool[s.tool] = { totalTokens: 0, totalCostCny: 0, count: 0 };
    byTool[s.tool].totalTokens += s.totalTokens;
    byTool[s.tool].totalCostCny += s.costCny;
    byTool[s.tool].count++;
  }

  const grandTotal = allSessions.reduce((a, s) => a + s.totalTokens, 0);
  const grandCost = allSessions.reduce((a, s) => a + s.costCny, 0);

  const toolOrder = ['cc', 'codex', 'reasonix'].filter(t => byTool[t]);

  const filtered = filterTool ? allSessions.filter(s => s.tool === filterTool) : allSessions;

  return (
    <div className="token-bar" onClick={() => setExpanded(!expanded)}>
      <div className="token-bar-main">
        <span className="token-bar-dot" />
        <span className="token-bar-total">
          {fmt(grandTotal)} tokens · ¥{grandCost.toFixed(2)}
        </span>
        {toolOrder.map((tool) => (
          <span
            key={tool}
            className={`token-cat-pill ${TOOL_CLASSES[tool]} ${filterTool === tool ? 'active' : ''}`}
            onClick={(e) => { e.stopPropagation(); setFilterTool(filterTool === tool ? null : tool); }}
          >
            {TOOL_ICONS[tool]} {byTool[tool].count} · ¥{byTool[tool].totalCostCny.toFixed(2)}
          </span>
        ))}
        <span className="token-bar-expand">{expanded ? '▲' : '▼'}</span>
      </div>

      {expanded && (
        <div className="token-bar-detail">
          <div className="token-detail-header">
            <span>{filterTool ? TOOL_ICONS[filterTool] + ' ' + (filterTool === 'cc' ? 'CC' : filterTool === 'codex' ? 'Codex' : 'Reasonix') : 'all'}</span>
            <span>model</span>
            <span>tokens</span>
            <span>¥ cost</span>
          </div>
          {filtered.map((s) => {
            const shortModel = s.model.replace(/-\d{8,}$/, '').replace(/-[0-9a-f]{8,}$/, '').slice(0, 20);
            const dispTitle = s.question ? s.question.slice(0, 28) : s.title;
            return (
              <div key={s.id} className="token-detail-row" title={s.question || s.title}>
                <span className="token-detail-session">{dispTitle}</span>
                <span className="token-detail-model">{shortModel || '--'}</span>
                <span className="token-detail-tokens">{fmt(s.totalTokens)}</span>
                <span className="token-detail-cost">¥{s.costCny.toFixed(2)}</span>
              </div>
            );
          })}
          <div className="token-detail-total">
            <span>{filtered.length} sessions</span>
            <span />
            <span>{fmt(filtered.reduce((a, s) => a + s.totalTokens, 0))}</span>
            <span>¥{filtered.reduce((a, s) => a + s.costCny, 0).toFixed(2)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default TokenBar;
