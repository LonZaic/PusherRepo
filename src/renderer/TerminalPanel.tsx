import React, { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

interface TerminalPanelProps {
  tabId: string;
  themeVersion: number;
  visible?: boolean;
  onCommandCapture?: (command: string) => void;
  onCommandAtLine?: (command: string, lineNumber: number) => void;
}

const TerminalPanel = forwardRef<{ focus: () => void; scrollToText: (text: string, targetIndex?: number) => number; scrollToBottom: () => void; scrollToLine: (line: number) => void }, TerminalPanelProps>(({ tabId, themeVersion, visible = true, onCommandCapture, onCommandAtLine }, ref) => {
  const terminalRef = useRef<HTMLDivElement>(null);
  const termInstance = useRef<Terminal | null>(null);
  const fitAddon = useRef<FitAddon | null>(null);
  const commandLines = useRef<number[]>([]);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useImperativeHandle(ref, () => ({
    focus: () => termInstance.current?.focus(),
    scrollToText: (text: string, targetIndex?: number): number => {
      const term = termInstance.current;
      if (!term || !text) return -1;
      const buffer = term.buffer.active;
      const totalLines = buffer.length;
      if (totalLines === 0) return -1;

      const needle = text.trim();
      const shortNeedle = needle.length > 40 ? needle.slice(0, 40) : needle;
      const stripRe = /^[\s│>❯▶●➤►▸\[\]╭╰├└─═]+/;
      const target = (targetIndex ?? 0) + 1;
      let matchCount = 0;

      // Helper: score a line for how well it matches the needle
      const matchScore = (lineText: string, search: string): number => {
        if (lineText.includes(search)) return search.length;
        // Check what prefix of search is present
        for (let len = search.length; len >= 10; len--) {
          if (lineText.includes(search.slice(0, len))) return len;
        }
        return 0;
      };

      // Pass 1: strip ANSI/TUI prefix + trim, forward search with scoring
      let bestLine = -1;
      let bestScore = 0;
      for (let i = 0; i < totalLines; i++) {
        const line = buffer.getLine(i);
        if (!line) continue;
        const clean = line.translateToString(true).replace(stripRe, '').trim();
        if (!clean) continue;
        const score = matchScore(clean, shortNeedle);
        if (score >= 15) {
          matchCount++;
          if (matchCount === target || targetIndex === undefined) {
            const scrollLine = Math.max(0, i - 3);
            term.scrollToLine(scrollLine);
            return i;
          }
        }
        if (score > bestScore) { bestScore = score; bestLine = i; }
      }

      // Pass 2: raw text, forward search
      matchCount = 0;
      for (let i = 0; i < totalLines; i++) {
        const line = buffer.getLine(i);
        if (!line) continue;
        if (line.translateToString(true).includes(shortNeedle)) {
          matchCount++;
          if (matchCount === target || targetIndex === undefined) {
            const scrollLine = Math.max(0, i - 3);
            term.scrollToLine(scrollLine);
            return i;
          }
        }
      }

      // Pass 3: try with first 15 chars (prefix-stripped)
      if (shortNeedle.length > 15) {
        const sub = shortNeedle.slice(0, 15);
        matchCount = 0;
        for (let i = 0; i < totalLines; i++) {
          const line = buffer.getLine(i);
          if (!line) continue;
          const clean = line.translateToString(true).replace(stripRe, '').trim();
          if (clean.includes(sub)) {
            matchCount++;
            if (matchCount === target || targetIndex === undefined) {
              const scrollLine = Math.max(0, i - 3);
              term.scrollToLine(scrollLine);
              return i;
            }
          }
        }
      }

      // Pass 4: try with concatenated adjacent lines (handles wrapped output)
      for (let i = 0; i < totalLines - 1; i++) {
        const l1 = buffer.getLine(i);
        const l2 = buffer.getLine(i + 1);
        if (!l1 || !l2) continue;
        const joined = l1.translateToString(true).replace(stripRe, '') + l2.translateToString(true).replace(stripRe, '');
        if (joined.includes(shortNeedle.slice(0, 30))) {
          const scrollLine = Math.max(0, i - 2);
          term.scrollToLine(scrollLine);
          return i;
        }
      }

      // Pass 5: best-effort — use the line with the highest partial match score
      if (bestScore >= 8 && bestLine >= 0) {
        const scrollLine = Math.max(0, bestLine - 3);
        term.scrollToLine(scrollLine);
        return bestLine;
      }

      term.scrollToBottom();
      return -1;
    },
    scrollToBottom: () => {
      termInstance.current?.scrollToBottom();
    },
    scrollToLine: (line: number) => {
      const term = termInstance.current;
      if (!term) return;
      const maxLine = term.buffer.active.length;
      term.scrollToLine(Math.max(0, Math.min(line, maxLine - 1)));
    },
  }));

  // Initialize terminal once
  useEffect(() => {
    if (!terminalRef.current) return;
    let mounted = true;
    // Reset command lines for fresh terminal
    commandLines.current = [];

    const root = document.documentElement;
    const cs = getComputedStyle(root);
    const isDark = cs.getPropertyValue('--app-is-dark').trim() === '1';
    const termBg = cs.getPropertyValue('--app-bg').trim() || '#1e1e2e';
    const termFg = cs.getPropertyValue('--app-text').trim() || '#cdd6f4';

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontSize: 14,
      fontFamily: "'Cascadia Code', 'Fira Code', 'Consolas', 'Courier New', monospace",
      lineHeight: 1.2,
      scrollback: 50000,
      theme: isDark ? {
        background: termBg,
        foreground: termFg,
        cursor: '#f5e0dc',
        selectionBackground: '#585b7055',
        black: '#45475a',
        red: '#f38ba8',
        green: '#a6e3a1',
        yellow: '#f9e2af',
        blue: '#89b4fa',
        magenta: '#f5c2e7',
        cyan: '#94e2d5',
        white: '#bac2de',
        brightBlack: '#585b70',
        brightRed: '#f38ba8',
        brightGreen: '#a6e3a1',
        brightYellow: '#f9e2af',
        brightBlue: '#89b4fa',
        brightMagenta: '#f5c2e7',
        brightCyan: '#94e2d5',
        brightWhite: '#a6adc8',
      } : {
        background: termBg,
        foreground: termFg,
        cursor: '#1e66f5',
        selectionBackground: '#00000020',
        black: '#1e1e2e',
        red: '#c0392b',
        green: '#1e8449',
        yellow: '#b7950b',
        blue: '#2471a3',
        magenta: '#6c3483',
        cyan: '#148f77',
        white: '#555555',
        brightBlack: '#888888',
        brightRed: '#e74c3c',
        brightGreen: '#27ae60',
        brightYellow: '#d4ac0d',
        brightBlue: '#3498db',
        brightMagenta: '#8e44ad',
        brightCyan: '#1abc9c',
        brightWhite: '#1e1e2e',
      },
      allowTransparency: false,
      cols: 80,
      rows: 30,
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(terminalRef.current);

    // Delay fit until layout is stable (prevents 0-dimension terminal freeze).
    // Triple rAF ensures the browser has completed layout, paint, and composite.
    const doFit = () => {
      if (!mounted || !visibleRef.current) return;
      try {
        fit.fit();
        const dims = fit.proposeDimensions();
        if (dims && dims.cols >= 10 && dims.rows >= 5 && dims.cols < 1000 && dims.rows < 500) {
          window.electronAPI.ptyResize(tabId, dims.cols, dims.rows);
        }
      } catch { /* fit may fail if container gone */ }
    };
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(doFit)));

    if (visible) term.focus();

    fitAddon.current = fit;
    termInstance.current = term;

    let lastCols = 0;
    let lastRows = 0;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const resizeObserver = new ResizeObserver(() => {
      if (!mounted || !visibleRef.current) return;
      try {
        fit.fit();
        const dims = fit.proposeDimensions();
        if (dims && (dims.cols !== lastCols || dims.rows !== lastRows) && dims.cols >= 10 && dims.cols < 1000) {
          lastCols = dims.cols;
          lastRows = dims.rows;
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            if (!mounted) return;
            window.electronAPI.ptyResize(tabId, dims.cols, dims.rows);
          }, 100);
        }
      } catch { /* ignore */ }
    });

    if (terminalRef.current) {
      resizeObserver.observe(terminalRef.current);
    }

    return () => {
      mounted = false;
      resizeObserver.disconnect();
      if (debounceTimer) clearTimeout(debounceTimer);
      try { term.dispose(); } catch { /* ignore */ }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // When terminal becomes visible, force a fit + refresh to recover from
  // display:none (which collapses dimensions to 0×0 and can stall rendering).
  useEffect(() => {
    if (!visible || !fitAddon.current || !termInstance.current) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Double rAF + small delay ensures the browser has finished layout after
    // the display:none → visible transition before we measure dimensions.
    const raf1 = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        timer = setTimeout(() => {
          const fit = fitAddon.current;
          const term = termInstance.current;
          if (!fit || !term) return;
          try {
            fit.fit();
            const dims = fit.proposeDimensions();
            if (dims && dims.cols >= 10 && dims.rows >= 5 && dims.cols < 1000 && dims.rows < 500) {
              window.electronAPI.ptyResize(tabId, dims.cols, dims.rows);
            }
            term.refresh();
          } catch { /* ignore */ }
        }, 50);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (timer) clearTimeout(timer);
    };
  }, [visible, tabId]);

  // When the window regains focus (user returns after being away,
  // system wakes from sleep, etc.), refresh the visible terminal.
  useEffect(() => {
    const onFocus = () => {
      if (!visibleRef.current || !fitAddon.current || !termInstance.current) return;
      requestAnimationFrame(() => {
        try {
          fitAddon.current?.fit();
          termInstance.current?.refresh();
        } catch { /* ignore */ }
      });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // Update terminal theme when themeVersion changes (skip first: init handles it)
  const themeInitRef = useRef(true);
  useEffect(() => {
    if (themeInitRef.current) {
      themeInitRef.current = false;
      return;
    }
    const term = termInstance.current;
    if (!term) return;

    const root = document.documentElement;
    const cs = getComputedStyle(root);
    const isDark = cs.getPropertyValue('--app-is-dark').trim() === '1';
    const termBg = cs.getPropertyValue('--app-bg').trim() || '#1e1e2e';
    const termFg = cs.getPropertyValue('--app-text').trim() || '#cdd6f4';

    term.options.theme = isDark ? {
      background: termBg,
      foreground: termFg,
      cursor: '#f5e0dc',
      selectionBackground: '#585b7055',
      black: '#45475a',
      red: '#f38ba8',
      green: '#a6e3a1',
      yellow: '#f9e2af',
      blue: '#89b4fa',
      magenta: '#f5c2e7',
      cyan: '#94e2d5',
      white: '#bac2de',
      brightBlack: '#585b70',
      brightRed: '#f38ba8',
      brightGreen: '#a6e3a1',
      brightYellow: '#f9e2af',
      brightBlue: '#89b4fa',
      brightMagenta: '#f5c2e7',
      brightCyan: '#94e2d5',
      brightWhite: '#a6adc8',
    } : {
      background: termBg,
      foreground: termFg,
      cursor: '#1e66f5',
      selectionBackground: '#00000020',
      black: '#1e1e2e',
      red: '#c0392b',
      green: '#1e8449',
      yellow: '#b7950b',
      blue: '#2471a3',
      magenta: '#6c3483',
      cyan: '#148f77',
      white: '#555555',
      brightBlack: '#888888',
      brightRed: '#e74c3c',
      brightGreen: '#27ae60',
      brightYellow: '#d4ac0d',
      brightBlue: '#3498db',
      brightMagenta: '#8e44ad',
      brightCyan: '#1abc9c',
      brightWhite: '#1e1e2e',
    };
  }, [themeVersion]);

  // Handle PTY output (filtered by tabId) — reset on switch
  useEffect(() => {
    if (termInstance.current) {
      termInstance.current.reset();
    }
    const cleanup = window.electronAPI.onPtyOutput((eventTabId, data) => {
      if (eventTabId === tabId && termInstance.current) {
        termInstance.current.write(data);
      }
    });
    return cleanup;
  }, [tabId]);

  // Forward keystrokes to PTY + capture commands + clipboard + line tracking
  useEffect(() => {
    const term = termInstance.current;
    if (!term) return;

    let lineBuf = '';

    // --- Copy on selection ---
    const selDispose = term.onSelectionChange(() => {
      const sel = term.getSelection();
      if (sel) {
        navigator.clipboard.writeText(sel).catch(() => {});
      }
    });

    // --- Right-click paste ---
    const ctxHandler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.terminal-container')) return;
      e.preventDefault();
      navigator.clipboard.readText().then((text) => {
        if (text) window.electronAPI.writeToTerminal(tabId, text);
      }).catch(() => {});
    };
    document.addEventListener('contextmenu', ctxHandler);

    const onDataDispose = term.onData((data) => {
      window.electronAPI.writeToTerminal(tabId, data);

      // Capture terminal input to detect commands
      for (const ch of data) {
        if (ch === '\r') {
          const cmd = lineBuf.trim();
          if (cmd.length >= 3) {
            if (onCommandCapture) onCommandCapture(cmd);
            // Record buffer line position for precise scroll targeting
            if (onCommandAtLine) {
              const t = termInstance.current;
              if (t) {
                const lineNum = t.buffer.active.baseY + t.buffer.active.cursorY;
                commandLines.current.push(lineNum);
                onCommandAtLine(cmd, lineNum);
              }
            }
          }
          lineBuf = '';
        } else if (ch === '\x7f' || ch === '\b') {
          lineBuf = lineBuf.slice(0, -1);
        } else if (ch === '\x03') {
          lineBuf = ''; // Ctrl+C
        } else if (ch.length === 1 && ch.charCodeAt(0) >= 32) {
          lineBuf += ch;
        }
      }
    });

    // --- Ctrl+Shift+R reset terminal (recover from stuck alternate screen) ---
    const resetHandler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.shiftKey && e.key === 'R')) return;
      const el = document.activeElement;
      if (!el || !el.closest('.terminal-container')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const t = termInstance.current;
      if (t) {
        try { t.reset(); } catch { /* ignore */ }
      }
    };
    document.addEventListener('keydown', resetHandler);

    // --- Ctrl+Shift+V paste from clipboard (only when terminal is focused) ---
    const keyHandler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.shiftKey && e.key === 'V')) return;
      const el = document.activeElement;
      if (!el || !el.closest('.terminal-container')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      navigator.clipboard.readText().then((text) => {
        if (text) window.electronAPI.writeToTerminal(tabId, text);
      }).catch(() => {});
    };
    document.addEventListener('keydown', keyHandler);

    return () => {
      onDataDispose.dispose();
      selDispose.dispose();
      document.removeEventListener('contextmenu', ctxHandler);
      document.removeEventListener('keydown', keyHandler);
      document.removeEventListener('keydown', resetHandler);
    };
  }, [tabId, onCommandCapture, onCommandAtLine]);

  return (
    <div style={{ display: visible ? '' : 'none', width: '100%', height: '100%' }}>
      <div ref={terminalRef} className="terminal-container" />
    </div>
  );
});

TerminalPanel.displayName = 'TerminalPanel';

export default TerminalPanel;
