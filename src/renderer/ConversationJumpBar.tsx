import React, { useEffect, useState, useRef, useCallback } from 'react';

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

interface ConversationJumpBarProps {
  onJump: (tool: string, id: string, projectPath: string, cwd: string) => void;
}

function fmt(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return String(n);
}

const TOOL_ICONS: Record<string, string> = { cc: '\u{1F916}', codex: '\u{1F4BB}', reasonix: '\u{1F9E0}' };

function ConversationJumpBar({ onJump }: ConversationJumpBarProps) {
  const [sessions, setSessions] = useState<SessionTokenEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    window.electronAPI.getAllSessionTokens().then((data) => {
      // Only keep sessions with tokens
      const filtered = data.filter(s => s.totalTokens > 0);
      filtered.sort((a, b) => b.totalTokens - a.totalTokens);
      setSessions(filtered);
    }).catch(() => {});
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    setClosing(false);
    setOpen(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 200);
  }, []);

  const handleClick = useCallback((s: SessionTokenEntry) => {
    const dir = s.projectPath || s.cwd;
    onJump(s.tool, s.id, dir, s.cwd || dir);
  }, [onJump]);

  if (sessions.length === 0) return null;

  return (
    <div
      className={`jump-bar-strip ${open || closing ? 'open' : ''}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* Thin strip indicator */}
      <div className="jump-bar-edge">
        <span className="jump-bar-edge-dots">
          <span className="jump-edge-dot" />
          <span className="jump-edge-dot" />
          <span className="jump-edge-dot" />
        </span>
      </div>

      {/* Expanded panel */}
      {(open || closing) && (
        <div className={`jump-bar-panel ${closing ? 'closing' : ''}`}>
          <div className="jump-bar-panel-header">
            conversations
            <span className="jump-bar-count">{sessions.length}</span>
          </div>
          <div className="jump-bar-list">
            {sessions.map((s) => {
              const label = s.question
                ? s.question.slice(0, 10)
                : s.title.slice(0, 10);
              const icon = TOOL_ICONS[s.tool] || '';
              return (
                <div
                  key={s.id}
                  className={`jump-bar-item ${s.tool}`}
                  onClick={() => handleClick(s)}
                  title={`${icon} ${s.question || s.title}\ntokens: ${s.totalTokens} · ¥${s.costCny.toFixed(2)}\n${s.model || ''}`}
                >
                  <span className="jump-item-icon">{icon}</span>
                  <span className="jump-item-label">{label}</span>
                  <span className="jump-item-tokens">{fmt(s.totalTokens)}</span>
                  <span className="jump-item-cost">¥{s.costCny.toFixed(2)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default ConversationJumpBar;
