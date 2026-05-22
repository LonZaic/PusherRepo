import React, { useCallback, useRef, useState, useEffect } from 'react';
import TerminalPanel from './TerminalPanel';
import CanvasPanel from './CanvasPanel';
import CommandPanel from './CommandPanel';
import TabBar from './TabBar';
import NewConversationDialog from './NewConversationDialog';
import ThemeDialog from './ThemeDialog';
import ImageOCRDialog from './ImageOCRDialog';
import NotesPanel from './NotesPanel';
import APISettingsDialog from './APISettingsDialog';
import FileDiffDialog from './FileDiffDialog';
import WeatherEffect from './WeatherEffect';
import type { WeatherType, WeatherIntensity } from './WeatherEffect';
import CostPanel from './CostPanel';
import QuestionNavStrip from './QuestionNavStrip';
import QADetailOverlay from './QADetailOverlay';
import AiInterventionBar from './AiInterventionBar';
import MemorySidebar from './MemorySidebar';
import { assignTabColor } from './tabColors';
import type { TabColor } from './tabColors';
import { addRecentCommand, addRecentProject } from './commandTracker';
import { DEFAULT_THEME, applyTheme } from './themeEngine';
import type { ThemeState } from './themeEngine';
import './App.css';

interface TabState {
  tabId: string;
  name: string;
  projectPath: string | null;
  cwd: string;
  color: TabColor;
  type: 'terminal' | 'canvas';
}

function App() {
  const [tabs, setTabs] = useState<TabState[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [writing, setWriting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [themeOpen, setThemeOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeState>(DEFAULT_THEME);
  const [themeVersion, setThemeVersion] = useState(0);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrImageDataUrl, setOcrImageDataUrl] = useState<string | null>(null);
  const termRefs = useRef<Record<string, { focus: () => void; scrollToText: (text: string, targetIndex?: number) => number; scrollToBottom: () => void; scrollToLine: (line: number) => void } | undefined>>({});

  // Learning Notes state
  const [noteMode, setNoteMode] = useState(false);
  const [notesPanelOpen, setNotesPanelOpen] = useState(false);
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [fileDiffOpen, setFileDiffOpen] = useState(false);
  const [fileDiffProjectPath, setFileDiffProjectPath] = useState<string | null>(null);
  const [costPanelOpen, setCostPanelOpen] = useState(false);

  // Weather effect state (controlled via menu)
  const [weatherType, setWeatherType] = useState<WeatherType>('off');
  const [weatherIntensity, setWeatherIntensity] = useState<WeatherIntensity>('light');
  const [notes, setNotes] = useState<LearningNote[]>([]);
  const [apiConfig, setApiConfig] = useState<APIConfig>(() => {
    try {
      const raw = localStorage.getItem('notes-api-config');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          provider: parsed.provider || 'anthropic',
          apiKey: parsed.apiKey || '',
          model: parsed.model || 'claude-sonnet-4-20250514',
          baseUrl: parsed.baseUrl || 'https://api.anthropic.com/v1/messages',
        };
      }
    } catch { /* ignore */ }
    return { provider: 'anthropic', apiKey: '', model: 'claude-sonnet-4-20250514', baseUrl: 'https://api.anthropic.com/v1/messages' };
  });
  const [noteStatus, setNoteStatus] = useState('');

  // Memory mode (independent from note mode)
  const [memoryMode, setMemoryMode] = useState(() => {
    try { return localStorage.getItem('memory-mode') === 'true'; }
    catch { return false; }
  });
  const memoryModeRef = useRef(memoryMode);
  memoryModeRef.current = memoryMode;

  // MemoryTravel state
  const [memorySidebarOpen, setMemorySidebarOpen] = useState(false);
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [memoryDocs, setMemoryDocs] = useState<MemoryDoc[]>([]);
  const [historicalSessions, setHistoricalSessions] = useState<{ id: string; tool: string; title: string }[]>([]);

  // Auto-diff: detect AI file changes and show toast
  const [autoDiffEnabled, setAutoDiffEnabled] = useState(() => {
    try { return localStorage.getItem('auto-diff-enabled') === 'true'; }
    catch { return false; }
  });
  const [diffToast, setDiffToast] = useState<{ tabId: string; dir: string; files: string[] } | null>(null);

  // AI intervention: correction queue
  const [correctionQueued, setCorrectionQueued] = useState<string | null>(null);

  // Q&A detail overlay
  const [qaDetailView, setQaDetailView] = useState<{ sessionId: string; tool: string; index: number } | null>(null);

  // Track buffer line numbers and text for each command, per tab — enables precise scroll targeting
  const commandLinePositions = useRef<Record<string, { line: number; text: string }[]>>({});

  const convMonitorRef = useRef({
    phase: 'idle' as 'idle' | 'collecting' | 'summarizing',
    question: '',
    answerBuffer: '',
    tabId: '',
    tabName: '',
    triggeredByNotes: false,
    silenceTimer: null as ReturnType<typeof setTimeout> | null,
    maxWaitTimer: null as ReturnType<typeof setTimeout> | null,
  });

  const activeTab = tabs.find((t) => t.tabId === activeTabId);

  // Track CWD overrides from cd commands in terminal
  const tabCwdOverrides = useRef<Record<string, string>>({});
  const [, setCwdTick] = useState(0);

  // Breathing indicator state per tab
  type IndicatorStatus = 'idle' | 'running' | 'waiting' | 'error' | 'completed';
  const tabIndicators = useRef<Record<string, { status: IndicatorStatus; silenceTimer: ReturnType<typeof setTimeout> | null }>>({});
  const [indicatorTick, setIndicatorTick] = useState(0);
  // Only start breathing when the user has sent a command to this tab
  const commandPending = useRef<Set<string>>(new Set());
  // Avoid stale closure in silence timer callback
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;

  // Track active AI session per tab: tabId → { sessionId, tool }
  const tabSessions = useRef<Record<string, { sessionId: string; tool: string }>>({});
  const [sessionTick, setSessionTick] = useState(0);

  const getIndicatorStatus = useCallback((tabId: string): IndicatorStatus => {
    return tabIndicators.current[tabId]?.status || 'idle';
  }, []);

  const handleSummarize = useCallback(async () => {
    const monitor = convMonitorRef.current;
    if (monitor.phase !== 'collecting') return;

    monitor.phase = 'summarizing';
    if (monitor.silenceTimer) clearTimeout(monitor.silenceTimer);
    if (monitor.maxWaitTimer) clearTimeout(monitor.maxWaitTimer);

    if (!apiConfig.apiKey) {
      setNoteStatus('API key not configured. Open Settings to configure.');
      convMonitorRef.current = { phase: 'idle', question: '', answerBuffer: '', tabId: '', tabName: '', triggeredByNotes: false, silenceTimer: null, maxWaitTimer: null };
      setTimeout(() => setNoteStatus(''), 4000);
      return;
    }

    const doNotes = monitor.triggeredByNotes;
    const doMemory = memoryModeRef.current;

    if (doNotes) setNoteStatus('Generating note...');
    if (doMemory && !doNotes) setNoteStatus('Extracting project memory...');

    try {
      // Note generation (only when triggered by noteMode)
      if (doNotes) {
        const result = await window.electronAPI.summarizeQA({
          question: monitor.question,
          answer: monitor.answerBuffer,
          tabId: monitor.tabId,
          tabName: monitor.tabName,
          config: apiConfig,
        });

        if (result.error) {
          setNoteStatus('Note generation failed: ' + result.error);
        } else if (result.note) {
          setNotes(prev => [result.note!, ...prev]);
          setNoteStatus('Note generated: ' + result.note.title);
        }
      }

      // Memory extraction (when memoryMode is on, regardless of noteMode)
      if (doMemory) {
        try {
          const tabProject = activeTab?.projectPath || null;
          const projectName = tabProject || activeTab?.name || 'general';

          const memResult = await window.electronAPI.extractMemory({
            question: monitor.question,
            answer: monitor.answerBuffer,
            config: apiConfig,
            projectName,
          });

          // Use AI-identified projects, merged with tab's projectPath
          const aiProjects: string[] = memResult.projects || [];
          const allProjects = [...new Set([
            ...aiProjects,
            ...(tabProject ? [tabProject] : [])
          ])];

          // Ensure docs exist for all identified projects
          if (allProjects.length > 0) {
            const now = Date.now();
            setMemoryDocs(prev => {
              let updated = [...prev];
              for (const proj of allProjects) {
                if (!updated.some(d => d.projectName === proj)) {
                  updated.push({
                    id: `memdoc-${Date.now()}-${proj.slice(0, 8)}`,
                    name: proj,
                    content: '',
                    projectName: proj,
                    conversationType: 'project',
                    updatedAt: now,
                  });
                }
              }
              return updated;
            });
          }

          if (memResult.entries && memResult.entries.length > 0) {
            setMemories(prev => [...memResult.entries!, ...prev]);
            if (!doNotes) {
              setNoteStatus(`Extracted ${memResult.entries.length} memories`);
            }
            // Append extracted content to the matching project doc(s)
            const newContent = memResult.entries!.map((e: MemoryEntry) =>
              `## ${e.type}\n- ${e.content.slice(0, 200)}\n`
            ).join('\n');
            setMemoryDocs(prev => {
              const now = Date.now();
              const target = allProjects[0];
              let updated = [...prev];
              if (target) {
                const idx = updated.findIndex(d => d.projectName === target);
                if (idx >= 0) {
                  updated[idx] = { ...updated[idx], content: updated[idx].content + '\n' + newContent, updatedAt: now };
                  return updated;
                }
              }
              // Fallback: update last doc
              if (updated.length > 0) {
                const lastIdx = updated.length - 1;
                updated[lastIdx] = { ...updated[lastIdx], content: updated[lastIdx].content + '\n' + newContent, updatedAt: now };
              }
              return updated;
            });
          } else if (!doNotes) {
            setNoteStatus('No new memories found in this conversation');
          }
        } catch { /* memory extraction is optional */ }
      }
    } catch (err: any) {
      setNoteStatus('Error: ' + (err.message || 'Unknown error'));
    }

    convMonitorRef.current = { phase: 'idle', question: '', answerBuffer: '', tabId: '', tabName: '', triggeredByNotes: false, silenceTimer: null, maxWaitTimer: null };
    setTimeout(() => setNoteStatus(''), 4000);
  }, [apiConfig]);

  // Initialize tabs from main process
  useEffect(() => {
    let cancelled = false;

    window.electronAPI.getTabs().then(({ tabs: rawTabs, activeTabId: aid }) => {
      if (cancelled) return;
      const existing: TabState[] = [];
      const withColors: TabState[] = [];
      for (const t of rawTabs) {
        const color = assignTabColor(t.projectPath, existing);
        const ts: TabState = { ...t, color };
        existing.push(ts);
        withColors.push(ts);
      }
      setTabs(withColors);
      setActiveTabId(aid);
      setLoading(false);
    }).catch((err) => {
      console.error('getTabs failed:', err);
      if (!cancelled) setLoading(false);
    });

    const unsubCreated = window.electronAPI.onTabCreated((tab) => {
      setTabs((prev) => {
        // deduplicate
        if (prev.some((t) => t.tabId === tab.tabId)) return prev;
        const color = assignTabColor(tab.projectPath, prev);
        return [...prev, { ...tab, color }];
      });
      // auto-switch to newly created tab (from menu or folder open)
      setActiveTabId(tab.tabId);
      setTimeout(() => termRefs.current[activeTabId]?.focus(), 80);
    });

    const unsubClosed = window.electronAPI.onTabClosed(({ tabId, activeTabId: newActive }) => {
      setTabs((prev) => prev.filter((t) => t.tabId !== tabId));
      setActiveTabId(newActive || '');
    });

    const unsubActivate = window.electronAPI.onActivateTab((tabId) => {
      setActiveTabId(tabId);
      setTimeout(() => termRefs.current[activeTabId]?.focus(), 50);
    });

    return () => {
      cancelled = true;
      unsubCreated();
      unsubClosed();
      unsubActivate();
    };
  }, []);

  // Write complete handler
  useEffect(() => {
    const cleanup = window.electronAPI.onWriteComplete((_result) => {
      setWriting(false);
    });
    return cleanup;
  }, []);

  // Load theme from localStorage and apply
  useEffect(() => {
    try {
      const raw = localStorage.getItem('app-theme');
      if (raw) {
        const saved: ThemeState = JSON.parse(raw);
        setTheme(saved);
        applyTheme(saved);
      }
    } catch { /* ignore */ }
  }, []);

  // Listen for theme menu IPC
  useEffect(() => {
    const unsub = window.electronAPI.onOpenTheme(() => setThemeOpen(true));
    return () => { if (unsub) unsub(); };
  }, []);

  // Handle new window initial project
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#initialProject=')) {
      const projectPath = decodeURIComponent(hash.slice('#initialProject='.length));
      window.electronAPI.createTab(projectPath, null).then(() => {
        window.location.hash = '';
      });
    }
  }, []);

  // Ctrl+Shift+V: paste clipboard image for OCR
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key === 'V') {
        e.preventDefault();
        navigator.clipboard.read().then((items) => {
          for (const item of items) {
            for (const type of item.types) {
              if (type.startsWith('image/')) {
                item.getType(type).then((blob) => {
                  const reader = new FileReader();
                  reader.onload = () => {
                    setOcrImageDataUrl(reader.result as string);
                    setOcrOpen(true);
                  };
                  reader.readAsDataURL(blob);
                });
                return;
              }
            }
          }
        }).catch(() => { /* clipboard read failed, likely no image */ });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Paste event: detect image in clipboard (exclude paste inside xterm textarea)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      const target = e.target as HTMLElement;
      if (target && (target.closest('.xterm-helper-textarea') || target.closest('textarea'))) return;
      for (const item of e.clipboardData.items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          const blob = item.getAsFile();
          if (!blob) return;
          const reader = new FileReader();
          reader.onload = () => {
            setOcrImageDataUrl(reader.result as string);
            setOcrOpen(true);
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  // Load notes, memories, and memory docs on mount
  useEffect(() => {
    window.electronAPI.loadNotes().then(setNotes).catch(() => {});
    window.electronAPI.loadMemories({}).then(setMemories).catch(() => {});
    window.electronAPI.loadMemoryDocs().then(setMemoryDocs).catch(() => {});
  }, []);

  // Persist memory docs to disk whenever they change
  const memoryDocsRef = useRef(memoryDocs);
  memoryDocsRef.current = memoryDocs;
  useEffect(() => {
    if (memoryDocs.length > 0) {
      window.electronAPI.saveAllMemoryDocs({ docs: memoryDocs }).catch(() => {});
    }
  }, [memoryDocs]);

  // Listen for Notes / Memory menu IPC events
  useEffect(() => {
    const unsubs = [
      window.electronAPI.onToggleNoteMode(() => setNoteMode(v => !v)),
      window.electronAPI.onOpenNotesPanel(() => setNotesPanelOpen(true)),
      window.electronAPI.onOpenAPISettings(() => setApiSettingsOpen(true)),
      window.electronAPI.onWeatherChange((data) => {
        setWeatherType(data.type as WeatherType);
        setWeatherIntensity(data.intensity as WeatherIntensity);
      }),
      window.electronAPI.onOpenCostPanel(() => setCostPanelOpen(true)),
      window.electronAPI.onOpenMemoryTravel(() => setMemorySidebarOpen(true)),
    ].filter(Boolean);
    const cleanups: (() => void)[] = [];
    for (const s of unsubs) {
      if (typeof s === 'function') cleanups.push(s);
    }
    return () => cleanups.forEach(fn => fn());
  }, []);

  // Monitor PTY output for conversation detection (silence-based)
  useEffect(() => {
    const SILENCE_MS = 2500;
    const cleanup = window.electronAPI.onPtyOutput((eventTabId, data) => {
      const monitor = convMonitorRef.current;
      if (monitor.phase !== 'collecting' || eventTabId !== monitor.tabId) return;

      monitor.answerBuffer += data;

      if (monitor.silenceTimer) clearTimeout(monitor.silenceTimer);
      monitor.silenceTimer = setTimeout(() => {
        if (convMonitorRef.current.phase === 'collecting') {
          handleSummarize();
        }
      }, SILENCE_MS);
    });
    return cleanup;
  }, [handleSummarize]);

  // Monitor PTY output for cd commands (so AI-initiated directory
  // changes also update the file-diff button's project directory).
  useEffect(() => {
    let buf = '';
    const cleanup = window.electronAPI.onPtyOutput((eventTabId, data) => {
      if (!activeTabId || eventTabId !== activeTabId) return;
      buf += data;
      // Keep only the last ~2KB to avoid unbounded growth
      if (buf.length > 4096) buf = buf.slice(-2048);
      // Strip ANSI escape sequences
      const stripped = buf.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
      // Match cd /d X:\path or cd X:\path (Windows / PowerShell / bash)
      const cdMatch = stripped.match(/(?:^|\n|\r)[\s>]*cd(?:\s+\/d)?\s+["']?([A-Za-z]:\\[^\s"'\r\n]+)/m);
      if (cdMatch) {
        const target = cdMatch[1].trim();
        const cwd = tabCwdOverrides.current[activeTabId] || activeTab?.projectPath || activeTab?.cwd;
        window.electronAPI.resolvePath(cwd || '', target).then((resolved) => {
          if (resolved) {
            tabCwdOverrides.current = { ...tabCwdOverrides.current, [activeTabId]: resolved };
            setCwdTick(t => t + 1);
          }
        }).catch(() => {});
      }
      // PowerShell: Set-Location
      const slMatch = stripped.match(/(?:^|\n|\r)[\s>]*Set-Location\s+["']?([A-Za-z]:\\[^\s"'\r\n]+)/im);
      if (slMatch) {
        const target = slMatch[1].trim();
        const cwd = tabCwdOverrides.current[activeTabId] || activeTab?.projectPath || activeTab?.cwd;
        window.electronAPI.resolvePath(cwd || '', target).then((resolved) => {
          if (resolved) {
            tabCwdOverrides.current = { ...tabCwdOverrides.current, [activeTabId]: resolved };
            setCwdTick(t => t + 1);
          }
        }).catch(() => {});
      }
    });
    return cleanup;
  }, [activeTabId, activeTab]);

  // Monitor PTY output for breathing indicator status
  useEffect(() => {
    const SILENCE_MS = 2500;
    const cleanup = window.electronAPI.onPtyOutput((eventTabId, data) => {
      // Strip ANSI for pattern matching
      const plain = data.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
      if (plain.length === 0) return;

      let entry = tabIndicators.current[eventTabId];
      if (!entry) {
        entry = { status: 'idle', silenceTimer: null };
        tabIndicators.current[eventTabId] = entry;
      }

      // Clear existing silence timer
      if (entry.silenceTimer) {
        clearTimeout(entry.silenceTimer);
        entry.silenceTimer = null;
      }

      // Error patterns (check first — highest priority)
      if (/(?:error|failed|exception|traceback|timeout|refused|ENOENT|EACCES|EPERM|abort|aborted|status\s*(?:4\d{2}|5\d{2}))/i.test(plain)) {
        entry.status = 'error';
      } else if (entry.status !== 'error' && /(?:\[y\/[nN]\]|\[Y\/n\]|\(y\/n\)|Do you want|Proceed\?|Continue\?|[Yy]es\/[Nn]o\b|confirm|\[Y\/N\/\?\])/i.test(plain)) {
        // Prompt patterns — only if not already in error state
        entry.status = 'waiting';
      } else if ((entry.status === 'idle' || entry.status === 'completed') && commandPending.current.has(eventTabId)) {
        // Only start breathing when the user has sent a command to this tab
        commandPending.current.delete(eventTabId);
        entry.status = 'running';
      }

      // Reset silence timer: after SILENCE_MS without output,
      // transition running/waiting/error → idle (if active tab) or completed (if background)
      const capturedTabId = eventTabId;
      entry.silenceTimer = setTimeout(() => {
        const e = tabIndicators.current[capturedTabId];
        if (!e) return;
        if (e.status === 'running' || e.status === 'waiting' || e.status === 'error') {
          e.status = capturedTabId === activeTabIdRef.current ? 'idle' : 'completed';
          e.silenceTimer = null;
          setIndicatorTick(t => t + 1);
        }
      }, SILENCE_MS);

      setIndicatorTick(t => t + 1);
    });
    return () => {
      cleanup();
      // Clear all silence timers
      for (const entry of Object.values(tabIndicators.current)) {
        if (entry.silenceTimer) clearTimeout(entry.silenceTimer);
      }
    };
  }, []);

  // Cleanup conversation monitor on unmount
  useEffect(() => {
    return () => {
      const m = convMonitorRef.current;
      if (m.silenceTimer) clearTimeout(m.silenceTimer);
      if (m.maxWaitTimer) clearTimeout(m.maxWaitTimer);
    };
  }, []);

  // Auto-diff: when AI finishes output, check for file changes
  const lastIndicatorRef = useRef<Record<string, IndicatorStatus>>({});
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const diffToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!autoDiffEnabled) return;
    for (const tabId of Object.keys(tabIndicators.current)) {
      const prev = lastIndicatorRef.current[tabId];
      const curr = tabIndicators.current[tabId]?.status;
      lastIndicatorRef.current[tabId] = curr;
      if (prev === 'running' && curr && curr !== 'running' && curr !== 'error') {
        const tab = tabsRef.current.find(t => t.tabId === tabId);
        const dir = tabCwdOverrides.current[tabId] || tab?.projectPath || tab?.cwd;
        if (!dir) continue;
        window.electronAPI.getChangedFiles(dir).then(files => {
          if (files && files.length > 0) {
            setDiffToast({ tabId, dir, files });
            if (diffToastTimer.current) clearTimeout(diffToastTimer.current);
            diffToastTimer.current = setTimeout(() => setDiffToast(null), 12000);
          }
        }).catch(() => {});
      }
    }
  }, [indicatorTick, autoDiffEnabled]);

  // Auto-send queued correction when AI finishes
  useEffect(() => {
    if (!correctionQueued || !activeTabId) return;
    const entry = tabIndicators.current[activeTabId];
    if (!entry || entry.status === 'running' || entry.status === 'waiting') return;
    // AI has finished, send the correction
    window.electronAPI.writeToTerminal(activeTabId, correctionQueued + '\r');
    setCorrectionQueued(null);
  }, [indicatorTick, correctionQueued, activeTabId]);

  // Cleanup diff toast timer
  useEffect(() => {
    return () => {
      if (diffToastTimer.current) clearTimeout(diffToastTimer.current);
    };
  }, []);

  const handleSwitchTab = useCallback(async (tabId: string) => {
    // Clear indicator for the tab being activated
    const entry = tabIndicators.current[tabId];
    if (entry && (entry.status === 'completed' || entry.status === 'error')) {
      entry.status = 'idle';
      if (entry.silenceTimer) { clearTimeout(entry.silenceTimer); entry.silenceTimer = null; }
      setIndicatorTick(t => t + 1);
    }
    // Clear any stale commandPending (safety net)
    commandPending.current.delete(tabId);
    if (tabId === activeTabId) return;
    const result = await window.electronAPI.switchTab(tabId);
    setActiveTabId(result.tabId);
    setTimeout(() => termRefs.current[activeTabId]?.focus(), 50);
  }, [activeTabId]);

  const handleCloseTab = useCallback(async (tabId: string) => {
    if (tabs.length <= 1) return;
    await window.electronAPI.closeTab(tabId);
  }, [tabs.length]);

  const handleNewConversation = useCallback(() => {
    setDialogOpen(true);
  }, []);

  const handleDialogConfirm = useCallback(async (
    projectPath: string | null,
    openInNewWindow: boolean,
    tabType?: 'terminal' | 'canvas',
  ) => {
    setDialogOpen(false);
    if (tabType === 'canvas') {
      await window.electronAPI.createCanvasTab();
    } else {
      if (projectPath) addRecentProject(projectPath);
      if (openInNewWindow) {
        await window.electronAPI.openNewWindow(projectPath);
      } else {
        await window.electronAPI.createTab(projectPath, null);
      }
    }
  }, []);

  const handleWriteCommand = useCallback((command: string, projectPath?: string) => {
    if (writing || !activeTabId) return;
    setWriting(true);
    commandPending.current.add(activeTabId);
    window.electronAPI.writeToTerminal(activeTabId, command);
    addRecentCommand(command, 'panel');
    if (projectPath) {
      tabCwdOverrides.current = { ...tabCwdOverrides.current, [activeTabId]: projectPath };
      setCwdTick(t => t + 1);
    } else {
      // Fallback: detect session resume commands and look up project path.
      // This handles the race where CommandPanel hasn't loaded sessions yet.
      const ccMatch = command.match(/claude\s+-r\s+"([a-f0-9-]{30,40})"/i);
      const cxMatch = command.match(/codex\s+resume\s+(\S+)/i);
      const rxMatch = command.match(/reasonix\s+-c\s+"([^"]+)"/i);
      if (ccMatch || cxMatch || rxMatch) {
        const capturedTabId = activeTabId;
        window.electronAPI.scanSessions().then((data) => {
          let found: any;
          if (ccMatch) found = data.cc?.find((s: any) => s.id === ccMatch[1]);
          else if (cxMatch) found = data.codex?.find((s: any) => s.id === cxMatch[1]);
          else if (rxMatch) found = data.reasonix?.find((s: any) => s.id === rxMatch![1]);
          const pp = found?.projectPath || found?.cwd;
          if (pp) {
            tabCwdOverrides.current = { ...tabCwdOverrides.current, [capturedTabId]: pp };
            setCwdTick(t => t + 1);
          }
        }).catch(() => {});
      }
    }
    termRefs.current[activeTabId]?.focus();
  }, [writing, activeTabId]);

  const handleResumeSession = useCallback(async (tool: string, id: string, command: string, cwd: string, projectPath: string) => {
    if (writing) return;
    setWriting(true);
    try {
      // Use the original cwd for the tab so CC/Codex/Reasonix can find
      // the session (sessions are stored under the original project directory).
      // Only override the file-diff button with the detected projectPath.
      const tab = await window.electronAPI.createTab(cwd || null, null);
      commandPending.current.add(tab.tabId);
      const dirForFileDiff = projectPath || cwd;
      if (dirForFileDiff) {
        tabCwdOverrides.current = { ...tabCwdOverrides.current, [tab.tabId]: dirForFileDiff };
        setCwdTick(t => t + 1);
      }
      window.electronAPI.writeToTerminal(tab.tabId, command);
      addRecentCommand(command, 'panel');
      // Set session for QuestionNavStrip
      tabSessions.current = { ...tabSessions.current, [tab.tabId]: { sessionId: id, tool } };
      setSessionTick(t => t + 1);
      window.dispatchEvent(new CustomEvent('refresh-recent'));
      termRefs.current[activeTabId]?.focus();
    } catch {
      setWriting(false);
    }
  }, [writing]);

  // Jump to conversation from CostPanel
  const handleCostJump = useCallback(async (tool: string, id: string, cwd: string) => {
    if (writing) return;
    setWriting(true);
    try {
      const tab = await window.electronAPI.createTab(cwd || null, null);
      commandPending.current.add(tab.tabId);
      let cmd: string;
      if (tool === 'cc') cmd = `claude -r "${id}"`;
      else if (tool === 'codex') cmd = `codex resume ${id}`;
      else if (tool === 'reasonix') cmd = `reasonix -c "${id}"`;
      else { setWriting(false); return; }
      window.electronAPI.writeToTerminal(tab.tabId, cmd);
      addRecentCommand(cmd, 'panel');
      // Set session for QuestionNavStrip
      tabSessions.current = { ...tabSessions.current, [tab.tabId]: { sessionId: id, tool } };
      setSessionTick(t => t + 1);
      window.dispatchEvent(new CustomEvent('refresh-recent'));
      termRefs.current[activeTabId]?.focus();
    } catch {
      setWriting(false);
    }
  }, [writing]);

  const injectContextIntoConfigs = useCallback(async (command: string, tab: TabState) => {
    if (!tab) return;
    try {
      // Search memories and notes relevant to this command
      const relevantMemories = await window.electronAPI.searchMemories(command, { limit: 8 });
      const relevantNotes = await window.electronAPI.searchNotes(command, 5);

      if (relevantMemories.length === 0 && relevantNotes.length === 0) return;

      // Inject into project CLAUDE.md + AGENTS.md
      const cwd = tabCwdOverrides.current[activeTabId] || tab.projectPath || tab.cwd;
      const TOOL_DOCS = [
        { method: 'POST', path: '/api/commands', description: '新增/覆盖自定义命令' },
        { method: 'GET', path: '/api/commands', description: '列出所有自定义命令' },
        { method: 'POST', path: '/api/memory', description: '存入项目记忆' },
        { method: 'GET', path: '/api/memory/search?q=关键词', description: '搜索记忆' },
        { method: 'GET', path: '/api/notes/search?q=关键词', description: '搜索学习笔记' },
        { method: 'GET', path: '/api/project/state', description: '查询项目状态' },
      ];

      await window.electronAPI.syncAllConfigs(cwd, relevantMemories, relevantNotes, TOOL_DOCS, {
        name: tab.name,
        stage: '开发中',
      });
    } catch { /* silent failure — injection is best-effort */ }
  }, [activeTabId]);

  const handleCommandCapture = useCallback((command: string) => {
    addRecentCommand(command, 'terminal');
    window.dispatchEvent(new CustomEvent('refresh-recent'));

    // Mark this tab as having a pending command → breathing starts on next PTY output
    if (activeTabId) commandPending.current.add(activeTabId);

    // Detect cd commands to track actual working directory
    const cdMatch = command.trim().match(/^cd\s+(.+)$/i);
    if (cdMatch && activeTabId) {
      const target = cdMatch[1].trim();
      // Try to resolve the target path
      const cwd = activeTab?.projectPath || activeTab?.cwd;
      if (cwd) {
        window.electronAPI.resolvePath(cwd, target).then((resolved) => {
          if (resolved) {
            tabCwdOverrides.current = { ...tabCwdOverrides.current, [activeTabId]: resolved };
            setCwdTick(t => t + 1);
          }
        }).catch(() => {});
      }
    }

    // Detect session commands for QuestionNavStrip
    // Match resume commands regardless of position in string, quotes optional
    const ccResume = command.match(/claude\s+(?:-r|--resume)\s+"?([a-f0-9-]{30,40})"?/i);
    const cxResume = command.match(/codex\s+resume\s+(\S+)/i);
    const rxResume = command.match(/reasonix\s+(?:-c|--continue)\s+"?([^"\s]{10,50})"?/i);
    const ccNew = !ccResume && /(?:^|[;&|])\s*claude\b/i.test(command);
    const cxNew = !cxResume && /(?:^|[;&|])\s*codex\b/i.test(command);
    const rxNew = !rxResume && /(?:^|[;&|])\s*reasonix\b/i.test(command);

    if (ccResume && activeTabId) {
      tabSessions.current = { ...tabSessions.current, [activeTabId]: { sessionId: ccResume[1], tool: 'cc' } };
      setSessionTick(t => t + 1);
    } else if (cxResume && activeTabId) {
      tabSessions.current = { ...tabSessions.current, [activeTabId]: { sessionId: cxResume[1], tool: 'codex' } };
      setSessionTick(t => t + 1);
    } else if (rxResume && activeTabId) {
      tabSessions.current = { ...tabSessions.current, [activeTabId]: { sessionId: rxResume[1], tool: 'reasonix' } };
      setSessionTick(t => t + 1);
    } else if ((ccNew || cxNew || rxNew) && activeTabId) {
      // New session — scan for it more aggressively
      const capturedTabId = activeTabId;
      const newTool = ccNew ? 'cc' : cxNew ? 'codex' : 'reasonix';

      // Try multiple scan attempts at different intervals for better reliability.
      // AI CLIs can take variable time to initialize and write session files.
      const cwd = tabCwdOverrides.current[activeTabId] || activeTab?.projectPath || activeTab?.cwd;
      const scanAttempts = [1500, 3000, 5000, 8000, 15000, 25000];
      for (const delay of scanAttempts) {
        setTimeout(async () => {
          if (tabSessions.current[capturedTabId]) return;
          try {
            const data = await window.electronAPI.scanSessions();
            const list = ((data as any)[newTool] || []) as any[];
            // Prefer sessions in the same working directory to avoid matching wrong sessions
            const sorted = [...list]
              .filter((s: any) => !cwd || !s.cwd || s.cwd === cwd || s.cwd.startsWith(cwd))
              .sort((a: any, b: any) => b.updatedAt - a.updatedAt);
            if (sorted.length > 0 && !tabSessions.current[capturedTabId]) {
              tabSessions.current = { ...tabSessions.current, [capturedTabId]: { sessionId: sorted[0].id, tool: newTool } };
              setSessionTick(t => t + 1);
            }
          } catch { /* */ }
        }, delay);
      }
    }

    // Memory mode and note mode are independent. Either one triggers conversation monitoring.
    if (!noteMode && !memoryModeRef.current) return;
    if (!apiConfig.apiKey) {
      if (noteMode) setNoteStatus('请先在设置中配置 API Key');
      if (memoryModeRef.current) setNoteStatus('请先在设置中配置 API Key 以启用记忆提取');
      setTimeout(() => setNoteStatus(''), 4000);
      return;
    }
    if (convMonitorRef.current.phase !== 'idle') return;

    const tab = activeTab;
    if (!tab) return;

    // Auto-create/update memory doc when memory mode is on
    // Only use tab.projectPath (deterministic) — AI handles project identification at summarization time
    if (memoryModeRef.current) {
      const now = Date.now();
      const tabProjectPath = tab.projectPath;
      setMemoryDocs(prev => {
        let updated = [...prev];

        if (tabProjectPath) {
          const existingIdx = updated.findIndex(d => d.projectName === tabProjectPath);
          if (existingIdx >= 0) {
            updated[existingIdx] = { ...updated[existingIdx], updatedAt: now };
          } else {
            updated.push({
              id: `memdoc-${Date.now()}-${tabProjectPath.slice(0, 10)}`,
              name: tabProjectPath,
              content: '',
              projectName: tabProjectPath,
              conversationType: 'project',
              updatedAt: now,
            });
          }
        }

        // If no projectPath and no docs at all, create a generic chat doc
        if (!tabProjectPath && updated.length === 0) {
          updated.push({
            id: `memdoc-${Date.now()}-chat`,
            name: '对话-1',
            content: '',
            projectName: null,
            conversationType: 'chat',
            updatedAt: now,
          });
        }

        return updated;
      });
    }

    const SILENCE_MS = 2500;
    const MAX_WAIT_MS = 60000;

    convMonitorRef.current = {
      phase: 'collecting',
      question: command,
      answerBuffer: '',
      tabId: tab.tabId,
      tabName: tab.name,
      triggeredByNotes: noteMode,
      silenceTimer: setTimeout(() => handleSummarize(), SILENCE_MS),
      maxWaitTimer: setTimeout(() => handleSummarize(), MAX_WAIT_MS),
    };

    // Inject relevant memories + notes into CLI configs
    injectContextIntoConfigs(command, tab);
  }, [noteMode, apiConfig, activeTab, handleSummarize, injectContextIntoConfigs]);

  const handleThemeApply = useCallback((t: ThemeState) => {
    setTheme(t);
    setThemeVersion((v) => v + 1);
    applyTheme(t);
    try { localStorage.setItem('app-theme', JSON.stringify(t)); } catch { /* ignore */ }
  }, []);

  const handleOCRInsert = useCallback((text: string) => {
    if (!activeTabId) return;
    addRecentCommand('(识图)', 'panel');
    window.electronAPI.writeToTerminal(activeTabId, text);
    termRefs.current[activeTabId]?.focus();
  }, [activeTabId]);

  const handleOpenOCR = useCallback(() => {
    setOcrImageDataUrl(null);
    setOcrOpen(true);
  }, []);

  const handleOpenFileDiff = useCallback(() => {
    const dir = tabCwdOverrides.current[activeTabId] || activeTab?.projectPath || activeTab?.cwd;
    if (!dir) return;
    setFileDiffProjectPath(dir);
    setFileDiffOpen(true);
  }, [activeTabId, activeTab]);

  const handleSaveAPIConfig = useCallback((config: APIConfig) => {
    setApiConfig(config);
    try { localStorage.setItem('notes-api-config', JSON.stringify(config)); } catch { /* ignore */ }
    setApiSettingsOpen(false);
  }, []);

  const handleUpdateNote = useCallback(async (noteId: string, updates: Partial<LearningNote>) => {
    const success = await window.electronAPI.updateNote(noteId, updates);
    if (success) {
      setNotes(prev => prev.map(n => n.id === noteId ? { ...n, ...updates, updatedAt: new Date().toISOString() } : n));
    }
  }, []);

  const handleDeleteNote = useCallback(async (noteId: string) => {
    const success = await window.electronAPI.deleteNote(noteId);
    if (success) {
      setNotes(prev => prev.filter(n => n.id !== noteId));
    }
  }, []);

  const handleExportNotes = useCallback(async (noteIds: string[]) => {
    const markdown = await window.electronAPI.exportNotes(noteIds);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'learning-notes-' + new Date().toISOString().slice(0, 10) + '.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  // Memory CRUD
  const handleUpdateMemory = useCallback(async (memoryId: string, updates: Partial<MemoryEntry>) => {
    const success = await window.electronAPI.updateMemory(memoryId, updates);
    if (success) {
      setMemories(prev => prev.map(m => m.id === memoryId ? { ...m, ...updates, updatedAt: new Date().toISOString() } : m));
    }
  }, []);

  const handleDeleteMemory = useCallback(async (memoryId: string) => {
    const success = await window.electronAPI.deleteMemory(memoryId);
    if (success) {
      setMemories(prev => prev.filter(m => m.id !== memoryId));
    }
  }, []);

  const handleRefreshMemories = useCallback(async () => {
    const mems = await window.electronAPI.loadMemories({});
    setMemories(mems);
  }, []);

  // Scan historical sessions on mount and when memorySidebar opens
  useEffect(() => {
    if (!memorySidebarOpen) return;
    window.electronAPI.scanSessions().then((data) => {
      const sessions: { id: string; tool: string; title: string }[] = [];
      for (const tool of ['cc', 'codex', 'reasonix'] as const) {
        for (const s of (data[tool] || [])) {
          sessions.push({ id: s.id, tool, title: s.title || s.id });
        }
      }
      setHistoricalSessions(sessions);
    }).catch(() => {});
  }, [memorySidebarOpen]);

  const handleSaveMemoryDoc = useCallback((docId: string, content: string) => {
    setMemoryDocs(prev => prev.map(d => d.id === docId ? { ...d, content, updatedAt: Date.now() } : d));
  }, []);

  const handleTransferMemoryDoc = useCallback(async (docId: string, cli: string, conversationId: string | null) => {
    const doc = memoryDocs.find(d => d.id === docId);
    if (!doc) return;
    const cwd = activeTab?.projectPath || activeTab?.cwd;
    if (!cwd) return;

    try {
      // Convert document content to memory entry and sync
      const memEntry: Partial<MemoryEntry> = {
        type: 'truth_source',
        content: doc.content.slice(0, 500),
        context: `From memory doc: ${doc.name}`,
        project: doc.projectName || cwd,
        tags: ['memory-transfer'],
        importance: 4,
        status: 'active',
        confidence: 'high',
      };
      const result = await window.electronAPI.addMemory(memEntry);
      if (result.memory) {
        setMemories(prev => [result.memory!, ...prev]);
      }
    } catch { /* transfer is best-effort */ }
  }, [memoryDocs, activeTab]);

  const handleInjectToCli = useCallback(async (params: { cli: string; memories: MemoryEntry[]; conversationId: string | null }) => {
    const { cli, memories: mems, conversationId } = params;
    const cwd = activeTab?.projectPath || activeTab?.cwd;
    if (!cwd) return;

    try {
      const TOOL_DOCS = [
        { method: 'POST', path: '/api/memory', description: '存入项目记忆' },
        { method: 'GET', path: '/api/memory/search?q=关键词', description: '搜索记忆' },
        { method: 'GET', path: '/api/notes/search?q=关键词', description: '搜索学习笔记' },
        { method: 'GET', path: '/api/project/state', description: '查询项目状态' },
      ];
      await window.electronAPI.syncAllConfigs(cwd, mems, [], TOOL_DOCS, {
        name: activeTab?.name || '',
        stage: '开发中',
      });

      // For existing conversations, also write hint to terminal
      if (conversationId && activeTabId) {
        const hint = `\n\x1b[90m[MemoryTravel] 已注入 ${mems.length} 条记忆到项目配置，下次对话自动带上\x1b[0m\n`;
        await window.electronAPI.writeToTerminal(activeTabId, hint);
      }
    } catch { /* best effort */ }
  }, [activeTab, activeTabId]);

  const handleShowQADetail = useCallback((sessionId: string, tool: string, index: number) => {
    setQaDetailView({ sessionId, tool, index });
  }, []);

  const handleScrollToBottom = useCallback(() => {
    termRefs.current[activeTabId]?.scrollToBottom();
  }, []);

  const handleToggleAutoDiff = useCallback(() => {
    setAutoDiffEnabled(v => {
      const next = !v;
      try { localStorage.setItem('auto-diff-enabled', String(next)); } catch { /* ignore */ }
      return next;
    });
    setDiffToast(null);
  }, []);

  const handleDismissDiffToast = useCallback(() => {
    if (diffToastTimer.current) clearTimeout(diffToastTimer.current);
    setDiffToast(null);
  }, []);

  const handleRevertAll = useCallback(async () => {
    if (!diffToast) return;
    for (const file of diffToast.files) {
      await window.electronAPI.revertFile(diffToast.dir, file);
    }
    setDiffToast(null);
  }, [diffToast]);

  const handleQueueCorrection = useCallback((text: string) => {
    setCorrectionQueued(text);
  }, []);

  const handleCancelQueue = useCallback(() => {
    setCorrectionQueued(null);
  }, []);

  // Track buffer line numbers + command text when a command is entered in a terminal
  const handleCommandAtLine = useCallback((commandText: string, lineNumber: number) => {
    if (!activeTabId) return;
    const entries = commandLinePositions.current[activeTabId] || [];
    entries.push({ line: lineNumber, text: commandText });
    commandLinePositions.current = { ...commandLinePositions.current, [activeTabId]: entries };
  }, [activeTabId]);

  // Navigate to a question: try recorded positions first, then Nth-occurrence buffer search.
  // On success, caches the line position so future clicks hit Strategy A (O(1)).
  const handleQuestionNavScrollToLine = useCallback((qIndex: number, fullQuestion: string) => {
    console.log('[App] scrollTo Q#' + (qIndex + 1) + ' q="' + fullQuestion?.slice(0, 60) + '"');
    if (!activeTabId || !fullQuestion) return;
    const session = tabSessions.current[activeTabId];
    if (!session) { console.log('[App] no session for tab'); return; }

    const normalize = (t: string) => t.replace(/\s+/g, ' ').trim();
    const needle = normalize(fullQuestion);

    // Strategy A: try already-cached positions
    const entries = commandLinePositions.current[activeTabId] || [];
    for (const entry of entries) {
      if (normalize(entry.text) === needle) {
        console.log('[App] Strategy A hit line=' + entry.line);
        termRefs.current[activeTabId]?.scrollToLine(entry.line);
        return;
      }
    }

    // Strategy B: Nth-occurrence forward buffer search
    console.log('[App] Strategy B: buffer search, activeTerm=' + !!termRefs.current[activeTabId]);
    if (!termRefs.current[activeTabId]) { console.log('[App] activeTerm is NULL!'); return; }

    const foundLine = termRefs.current[activeTabId].scrollToText(fullQuestion, qIndex);
    if (foundLine >= 0) {
      // Cache for future Strategy A hits (Issue 3 fix)
      const newEntries = [...entries, { line: foundLine, text: fullQuestion }];
      commandLinePositions.current = { ...commandLinePositions.current, [activeTabId]: newEntries };
      console.log('[App] cached position line=' + foundLine + ' total cached=' + newEntries.length);
    }
  }, [activeTabId]);

  const handleProjectOpen = useCallback((projectPath: string) => {
    addRecentProject(projectPath);
  }, []);

  // Proactive session detection: when active tab has no known session,
  // try getMostRecentSession as a fallback so QuestionNavStrip works.
  useEffect(() => {
    if (!activeTabId) return;
    if (tabSessions.current[activeTabId]) return;
    let cancelled = false;
    // Try immediately, then retry after a delay (session file may not exist yet)
    const attempt = () => {
      if (cancelled || tabSessions.current[activeTabId]) return;
      window.electronAPI.getMostRecentSession().then((s) => {
        if (cancelled || !s) return;
        if (!tabSessions.current[activeTabId]) {
          tabSessions.current = { ...tabSessions.current, [activeTabId]: { sessionId: s.sessionId, tool: s.tool || 'cc' } };
          setSessionTick(t => t + 1);
        }
      }).catch(() => {});
    };
    attempt();
    const t1 = setTimeout(attempt, 3000);
    const t2 = setTimeout(attempt, 8000);
    return () => {
      cancelled = true;
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [activeTabId]);

  const activeSession = tabSessions.current[activeTabId];

  const glassActive = theme.mode === 'image' && theme.glassEnabled && theme.backgroundImage;
  const bgStyle: React.CSSProperties = {};
  if (theme.mode === 'gradient' && theme.gradientColors.length >= 2) {
    bgStyle.background = `linear-gradient(${theme.gradientAngle}deg, ${theme.gradientColors.join(', ')})`;
  } else if (theme.mode === 'image' && theme.backgroundImage) {
    bgStyle.backgroundImage = `url(${theme.backgroundImage})`;
    bgStyle.backgroundSize = 'cover';
    bgStyle.backgroundPosition = 'center';
  } else {
    bgStyle.background = theme.solidColor || DEFAULT_THEME.solidColor;
  }

  return (
    <div className="app" style={bgStyle}>
      {glassActive && (
        <div
          className="app-glass-layer active"
          style={{
            background: `${theme.glassColor}${Math.round(theme.glassOpacity * 255).toString(16).padStart(2, '0')}`,
            backdropFilter: `blur(${theme.glassBlur}px)`,
            WebkitBackdropFilter: `blur(${theme.glassBlur}px)`,
          }}
        />
      )}
      <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
        <TabBar
          tabs={tabs}
          activeTabId={activeTabId}
          onSwitch={handleSwitchTab}
          onClose={handleCloseTab}
          onNewConversation={handleNewConversation}
          noteMode={noteMode}
          getIndicatorStatus={getIndicatorStatus}
          indicatorTick={indicatorTick}
          onToggleNoteMode={() => setNoteMode(v => !v)}
          notesPanelOpen={notesPanelOpen}
          onToggleNotesPanel={() => setNotesPanelOpen(v => !v)}
          memoryMode={memoryMode}
          onToggleMemoryMode={() => {
            setMemoryMode(v => {
              const next = !v;
              localStorage.setItem('memory-mode', String(next));
              return next;
            });
          }}
          onOpenMemorySidebar={() => setMemorySidebarOpen(true)}
        />
        <div className="main-content">
          <CommandPanel
            onWriteCommand={handleWriteCommand}
            writing={writing}
            currentProjectPath={activeTab?.projectPath || null}
            onProjectOpen={handleProjectOpen}
            onOpenOCR={handleOpenOCR}
            onOpenFileDiff={handleOpenFileDiff}
            onResumeSession={handleResumeSession}
            autoDiffEnabled={autoDiffEnabled}
            onToggleAutoDiff={handleToggleAutoDiff}
          />
          <div className="terminal-area">
          <div className="terminal-wrapper">
            {loading ? (
              <div className="loading-hint">正在连接终端...</div>
            ) : tabs.length === 0 ? (
              <div className="loading-hint">点击 + 新建标签</div>
            ) : (
              <>
                {tabs.map(tab => (
                  tab.type === 'canvas' ? (
                    tab.tabId === activeTabId ? (
                      <CanvasPanel
                        key={tab.tabId}
                        tabId={tab.tabId}
                      />
                    ) : null
                  ) : (
                    <TerminalPanel
                      key={tab.tabId}
                      ref={(instance) => {
                        if (instance) {
                          termRefs.current[tab.tabId] = instance;
                        } else {
                          delete termRefs.current[tab.tabId];
                        }
                      }}
                      tabId={tab.tabId}
                      visible={tab.tabId === activeTabId}
                      themeVersion={themeVersion}
                      onCommandCapture={handleCommandCapture}
                      onCommandAtLine={handleCommandAtLine}
                    />
                  )
                ))}
              </>
            )}
            {activeTab?.type === 'terminal' && (
              <QuestionNavStrip
                key={`qnav-${activeTabId}`}
                sessionId={activeSession?.sessionId || null}
                tool={activeSession?.tool || 'cc'}
                onShowQADetail={handleShowQADetail}
                onScrollToBottom={handleScrollToBottom}
                onScrollToQuestion={handleQuestionNavScrollToLine}
              />
            )}
            {activeTab?.type === 'terminal' && (
              <AiInterventionBar
                visible={getIndicatorStatus(activeTabId) === 'running' || getIndicatorStatus(activeTabId) === 'waiting'}
                tool={activeSession?.tool || 'cc'}
                correctionQueued={correctionQueued}
                onQueueCorrection={handleQueueCorrection}
                onCancelQueue={handleCancelQueue}
              />
            )}
            {diffToast && activeTabId && (
              <div className="diff-toast">
                <span className="diff-toast-icon">&#x26A0;</span>
                <span className="diff-toast-text">
                  AI 修改了 <strong>{diffToast.files.length}</strong> 个文件
                </span>
                <button
                  className="diff-toast-view-btn"
                  onClick={() => {
                    const dir = tabCwdOverrides.current[activeTabId] || activeTab?.projectPath || activeTab?.cwd;
                    if (dir) {
                      setFileDiffProjectPath(dir);
                      setFileDiffOpen(true);
                    }
                    setDiffToast(null);
                  }}
                >
                  查看变更
                </button>
                <button className="diff-toast-revert-btn" onClick={handleRevertAll}>
                  回滚全部
                </button>
                <button className="diff-toast-close-btn" onClick={handleDismissDiffToast}>
                  &times;
                </button>
              </div>
            )}
          </div>
          {memorySidebarOpen && (
            <MemorySidebar
              open={memorySidebarOpen}
              memoryMode={memoryMode}
              memoryDocs={memoryDocs}
              currentProjectName={activeTab?.projectPath || activeTab?.name || ''}
              onClose={() => setMemorySidebarOpen(false)}
              onToggleMemoryMode={() => {
                setMemoryMode(v => {
                  const next = !v;
                  localStorage.setItem('memory-mode', String(next));
                  return next;
                });
              }}
              onSaveDoc={handleSaveMemoryDoc}
              onTransferDoc={handleTransferMemoryDoc}
              historicalSessions={historicalSessions}
            />
          )}
          </div>
          {notesPanelOpen && (
            <NotesPanel
              open={notesPanelOpen}
              notes={notes}
              onClose={() => setNotesPanelOpen(false)}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
              onExport={handleExportNotes}
            />
          )}
        </div>
      </div>
      <NewConversationDialog
        open={dialogOpen}
        currentProjectPath={activeTab?.projectPath || null}
        currentProjectName={activeTab?.projectPath ? activeTab.name : ''}
        onClose={() => setDialogOpen(false)}
        onConfirm={handleDialogConfirm}
      />
      <ThemeDialog
        open={themeOpen}
        onClose={() => setThemeOpen(false)}
        theme={theme}
        onApply={handleThemeApply}
      />
      <ImageOCRDialog
        open={ocrOpen}
        imageDataUrl={ocrImageDataUrl}
        onClose={() => { setOcrOpen(false); setOcrImageDataUrl(null); }}
        onInsert={handleOCRInsert}
      />
      <APISettingsDialog
        open={apiSettingsOpen}
        config={apiConfig}
        onClose={() => setApiSettingsOpen(false)}
        onSave={handleSaveAPIConfig}
      />
      <FileDiffDialog
        open={fileDiffOpen}
        projectPath={fileDiffProjectPath}
        onClose={() => { setFileDiffOpen(false); setFileDiffProjectPath(null); }}
      />
      {noteStatus && <div className="note-status-toast">{noteStatus}</div>}
      <WeatherEffect type={weatherType} intensity={weatherIntensity} />
      {qaDetailView && (
        <QADetailOverlay
          sessionId={qaDetailView.sessionId}
          tool={qaDetailView.tool}
          index={qaDetailView.index}
          onClose={() => setQaDetailView(null)}
          onScrollToTerminal={(text) => termRefs.current[activeTabId]?.scrollToText(text)}
        />
      )}
      <CostPanel
        open={costPanelOpen}
        onClose={() => setCostPanelOpen(false)}
        onJump={handleCostJump}
      />
    </div>
  );
}

export default App;
