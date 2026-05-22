import React, { useEffect, useState } from 'react';

interface QADetailOverlayProps {
  sessionId: string;
  tool: string;
  index: number;
  onClose: () => void;
  onScrollToTerminal?: (text: string) => void;
}

function QADetailOverlay({ sessionId, tool, index, onClose, onScrollToTerminal }: QADetailOverlayProps) {
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<QADetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    window.electronAPI.getSessionQADetail(sessionId, tool, index).then((data) => {
      if (data) {
        setDetail(data);
      } else {
        setError('无法读取该条问答内容');
      }
      setLoading(false);
    }).catch(() => {
      setError('读取失败');
      setLoading(false);
    });
  }, [sessionId, tool, index]);

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="qa-overlay-backdrop" onClick={onClose}>
      <div className="qa-overlay-panel" onClick={(e) => e.stopPropagation()}>
        <div className="qa-overlay-header">
          <span className="qa-overlay-title">Q#{index + 1}</span>
          <div className="qa-overlay-header-actions">
            {detail && onScrollToTerminal && (
              <button
                className="qa-overlay-scroll-btn"
                onClick={() => onScrollToTerminal(detail.question.slice(0, 40))}
                title="在终端中定位"
              >
                ↓ 终端定位
              </button>
            )}
            <button className="qa-overlay-close-btn" onClick={onClose}>
              &times;
            </button>
          </div>
        </div>
        <div className="qa-overlay-body">
          {loading ? (
            <div className="qa-overlay-loading">加载中...</div>
          ) : error ? (
            <div className="qa-overlay-error">{error}</div>
          ) : detail ? (
            <>
              <div className="qa-overlay-section qa-overlay-question">
                <div className="qa-overlay-section-label">问题</div>
                <div className="qa-overlay-section-content">{detail.question}</div>
              </div>
              <div className="qa-overlay-divider" />
              <div className="qa-overlay-section qa-overlay-answer">
                <div className="qa-overlay-section-label">回答</div>
                <div className="qa-overlay-section-content">{detail.answer}</div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default QADetailOverlay;
