import React, { useState, useRef, useEffect } from 'react';

const AI_NAMES: Record<string, string> = {
  cc: 'Claude Code',
  codex: 'Codex',
  reasonix: 'Reasonix',
};

interface AiInterventionBarProps {
  visible: boolean;
  tool: string;
  correctionQueued: string | null;
  onQueueCorrection: (text: string) => void;
  onCancelQueue: () => void;
}

function AiInterventionBar({ visible, tool, correctionQueued, onQueueCorrection, onCancelQueue }: AiInterventionBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (expanded && inputRef.current) {
      inputRef.current.focus();
    }
  }, [expanded]);

  // Reset expanded when visible changes or correction is queued/cancelled
  useEffect(() => {
    if (!visible) {
      setExpanded(false);
      setText('');
    }
  }, [visible]);

  useEffect(() => {
    if (correctionQueued !== null) {
      setExpanded(false);
      setText('');
    }
  }, [correctionQueued]);

  if (!visible) return null;

  const handleSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onQueueCorrection(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSubmit();
    if (e.key === 'Escape') setExpanded(false);
  };

  const aiName = AI_NAMES[tool] || 'AI';

  return (
    <div className={`ai-intervention-bar${expanded ? ' expanded' : ''}${correctionQueued ? ' queued' : ''}`}>
      {correctionQueued ? (
        <div className="intervention-queued-row">
          <span className="intervention-queued-icon">✓</span>
          <span className="intervention-queued-label">已排队，将在 {aiName} 回复结束后发送</span>
          <button className="intervention-cancel-btn" onClick={onCancelQueue} title="取消排队">
            ×
          </button>
        </div>
      ) : expanded ? (
        <div className="intervention-expanded-row">
          <span className="intervention-expanded-label">纠正 {aiName} 的方向：</span>
          <input
            ref={inputRef}
            className="intervention-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="告诉 AI 哪里不对..."
          />
          <button className="intervention-submit-btn" onClick={handleSubmit}>排队发送</button>
          <button className="intervention-cancel-btn" onClick={() => setExpanded(false)} title="取消">×</button>
        </div>
      ) : (
        <div className="intervention-idle-row">
          <span className="intervention-dot" />
          <span className="intervention-ai-name">{aiName} 工作中</span>
          <div className="intervention-spacer" />
          <button className="intervention-action-btn" onClick={() => setExpanded(true)}>
            纠正方向
          </button>
        </div>
      )}
    </div>
  );
}

export default AiInterventionBar;
