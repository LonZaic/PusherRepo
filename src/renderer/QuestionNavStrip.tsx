import React, { useEffect, useState, useRef, useCallback } from 'react';

interface QuestionEntry {
  index: number;
  question: string;
  fullQuestion: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costCny: number;
  model: string;
  provider: string;
}

interface QuestionNavStripProps {
  sessionId: string | null;
  tool: string;
  onShowQADetail: (sessionId: string, tool: string, index: number) => void;
  onScrollToBottom: () => void;
  onScrollToQuestion?: (index: number, fullQuestion: string) => void;
}

function formatTokens(n: number): string {
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}

function QuestionNavStrip({ sessionId, tool, onShowQADetail, onScrollToBottom, onScrollToQuestion }: QuestionNavStripProps) {
  const [questions, setQuestions] = useState<QuestionEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [detectedSessionId, setDetectedSessionId] = useState<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loaded = useRef(false);

  const effectiveSessionId = sessionId || detectedSessionId;

  // Auto-detect session when none provided
  useEffect(() => {
    if (sessionId) {
      setDetectedSessionId(null);
      return;
    }
    let cancelled = false;
    window.electronAPI.getMostRecentSession().then((s) => {
      if (!cancelled && s) {
        setDetectedSessionId(s.sessionId);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [sessionId]);

  // Load questions when sessionId changes
  useEffect(() => {
    if (!effectiveSessionId) {
      setQuestions([]);
      loaded.current = false;
      return;
    }
    window.electronAPI.getSessionQuestions(effectiveSessionId, tool).then((data) => {
      setQuestions(data || []);
      loaded.current = (data || []).length > 0;
    }).catch(() => {
      setQuestions([]);
      loaded.current = false;
    });
  }, [effectiveSessionId, tool]);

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

  const handleQuestionClick = useCallback((q: QuestionEntry) => {
    setActiveIndex(q.index);
    if (onScrollToQuestion) {
      onScrollToQuestion(q.index, q.fullQuestion || q.question);
    } else if (effectiveSessionId) {
      onShowQADetail(effectiveSessionId, tool, q.index);
    }
  }, [effectiveSessionId, tool, onShowQADetail, onScrollToQuestion]);

  const handleDetailClick = useCallback((e: React.MouseEvent, q: QuestionEntry) => {
    e.stopPropagation();
    if (effectiveSessionId) {
      onShowQADetail(effectiveSessionId, tool, q.index);
    }
  }, [effectiveSessionId, tool, onShowQADetail]);

  const handleScrollBottom = useCallback(() => {
    onScrollToBottom();
    setActiveIndex(null);
  }, [onScrollToBottom]);

  const hasSession = !!effectiveSessionId;
  const hasQuestions = questions.length > 0;

  return (
    <div
      className={`qnav-strip${loaded.current ? ' qnav-loaded' : ''} ${open || closing ? 'open' : ''}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* Thin edge indicator */}
      <div className="qnav-edge" title="问答导航">
        <span className="qnav-edge-dots">
          <span className="qnav-edge-dot" />
          <span className="qnav-edge-dot" />
          <span className="qnav-edge-dot" />
        </span>
      </div>

      {/* Expanded panel */}
      {(open || closing) && (
        <div className={`qnav-panel ${closing ? 'closing' : ''}`}>
          <div className="qnav-header">
            <span>问答导航</span>
            {hasQuestions && <span className="qnav-count">{questions.length}</span>}
          </div>
          <div className="qnav-list">
            {!hasSession ? (
              <div className="qnav-empty">未检测到活跃的 AI 会话</div>
            ) : !hasQuestions ? (
              <div className="qnav-empty">暂无问答记录</div>
            ) : (
              questions.map((q) => (
                <div
                  key={q.index}
                  className={`qnav-item${activeIndex === q.index ? ' active' : ''}`}
                  onClick={() => handleQuestionClick(q)}
                  title={`Q${q.index + 1}: ${q.fullQuestion}\nTokens: ${q.totalTokens} | 费用: ¥${q.costCny.toFixed(3)}`}
                >
                  <span className="qnav-index">#{q.index + 1}</span>
                  <span className="qnav-label">{q.question}</span>
                  <span className="qnav-tokens" title={`${q.inputTokens}+${q.outputTokens} tokens`}>
                    {formatTokens(q.totalTokens)}
                  </span>
                  <button
                    className="qnav-detail-btn"
                    onClick={(e) => handleDetailClick(e, q)}
                    title="查看问答详情"
                  >
                    ⊞
                  </button>
                </div>
              ))
            )}
          </div>
          <div className="qnav-footer-row">
            <span className="qnav-footer-session" title={effectiveSessionId || ''}>
              {detectedSessionId && !sessionId ? '(自动检测) ' : ''}
              {effectiveSessionId ? effectiveSessionId.slice(0, 12) + '...' : ''}
            </span>
          </div>
          <div className="qnav-scroll-bottom" onClick={handleScrollBottom} title="滚动到终端底部">
            <span className="qnav-scroll-icon">↓</span>
            <span>回到底部</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default QuestionNavStrip;
