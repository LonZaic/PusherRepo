interface APIConfig {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl: string;
}

interface LearningNote {
  id: string;
  sessionId: string;
  tabId: string;
  tabName: string;
  question: string;
  answer: string;
  title: string;
  summary: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

interface TabInfo {
  tabId: string;
  name: string;
  projectPath: string | null;
  cwd: string;
  type: 'terminal' | 'canvas';
}

interface SessionEntry {
  id: string;
  tool: 'cc' | 'codex' | 'reasonix';
  toolName: string;
  title: string;
  subtitle: string;
  cwd: string;
  projectPath: string;
  startedAt: number;
  updatedAt: number;
  kind: string;
  status: string;
}

interface SessionScanResult {
  cc: SessionEntry[];
  codex: SessionEntry[];
  reasonix: SessionEntry[];
  total: number;
}

interface FileNode {
  name: string;
  path: string;
  isDir: boolean;
  children: FileNode[];
  changed: boolean;
}

interface DiffLine {
  type: 'add' | 'delete' | 'context';
  oldLine?: number;
  newLine?: number;
  content: string;
}

interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

interface FileDiffResult {
  file: string;
  diff: DiffHunk[];
  staged: DiffHunk[];
}

interface TokenModelData {
  inputTokens: number;
  outputTokens: number;
  inputPrice: number;
  outputPrice: number;
  provider: string;
  cost: number;
}

interface TokenData {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cost: number;
  costCny: number;
  models: Record<string, TokenModelData>;
  error?: string;
}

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

interface QADetail {
  index: number;
  question: string;
  answer: string;
}

interface MemoryEntry {
  id: string;
  type: 'task_state' | 'design_decision' | 'truth_source' | 'user_preference';
  content: string;
  context: string;
  project: string;
  source: {
    cli: 'cc' | 'codex' | 'reasonix';
    sessionId: string;
    questionIndex: number;
  };
  tags: string[];
  importance: number;
  status: 'active' | 'superseded' | 'user_modified';
  supersededBy: string | null;
  confidence: 'high' | 'medium' | 'low';
  replaces: string | null;
  createdAt: string;
  updatedAt: string;
}

interface MemoryDoc {
  id: string;
  name: string;
  content: string;
  projectName: string | null;
  conversationType: 'project' | 'chat';
  updatedAt: number;
}

interface ConfigEntry {
  key: string;
  name: string;
  format: string;
}

interface SyncResult {
  key: string;
  path: string;
  ok: boolean;
}

interface HandoffParams {
  projectName?: string;
  projectCwd?: string;
  projectStack?: string;
  projectStage?: string;
}

interface ElectronAPI {
  writeToTerminal: (tabId: string, content: string) => void;
  onPtyOutput: (callback: (tabId: string, data: string) => void) => () => void;
  onWriteComplete: (callback: (result: { success: boolean; length?: number; error?: string; tabId?: string }) => void) => () => void;
  ptyResize: (tabId: string, cols: number, rows: number) => void;
  createTab: (projectPath: string | null, tabName: string | null) => Promise<TabInfo>;
  closeTab: (tabId: string) => Promise<{ activeTabId: string }>;
  switchTab: (tabId: string) => Promise<{ tabId: string }>;
  getTabs: () => Promise<{ tabs: TabInfo[]; activeTabId: string }>;
  onTabCreated: (callback: (tab: TabInfo) => void) => () => void;
  onTabClosed: (callback: (data: { tabId: string; activeTabId: string }) => void) => () => void;
  onActivateTab: (callback: (tabId: string) => void) => () => void;
  openNewWindow: (projectPath: string | null) => Promise<void>;
  getConnectionInfo: () => Promise<{ ip: string; port: number }>;
  scanSessions: () => Promise<SessionScanResult>;
  createCanvasTab: () => Promise<TabInfo>;
  spawnAiPty: (tabId: string) => Promise<{ success: boolean }>;
  killAiPty: (tabId: string) => Promise<{ success: boolean }>;
  aiPtyWrite: (tabId: string, content: string) => void;
  aiPtyResize: (tabId: string, cols: number, rows: number) => void;
  onAiPtyOutput: (callback: (tabId: string, data: string) => void) => () => void;
  onAiPtyExited: (callback: (tabId: string, exitCode: number) => void) => () => void;
  ocrRecognize: (dataUrl: string) => Promise<string>;
  openExternal: (url: string) => void;
  onOpenTheme: (callback: () => void) => () => void;
  // Learning Notes
  summarizeQA: (params: {
    question: string;
    answer: string;
    tabId: string;
    tabName: string;
    config: APIConfig;
  }) => Promise<{ note: LearningNote | null; error?: string }>;
  loadNotes: () => Promise<LearningNote[]>;
  updateNote: (noteId: string, updates: Partial<LearningNote>) => Promise<boolean>;
  deleteNote: (noteId: string) => Promise<boolean>;
  exportNotes: (noteIds: string[]) => Promise<string>;
  getNotesPath: () => Promise<string>;
  onToggleNoteMode: (callback: () => void) => () => void;
  onOpenNotesPanel: (callback: () => void) => () => void;
  onOpenAPISettings: (callback: () => void) => () => void;
  onNoteGenerated: (callback: (note: LearningNote) => void) => () => void;
  // Weather
  onWeatherChange: (callback: (data: { type: string; intensity: string }) => void) => () => void;
  onOpenCostPanel: (callback: () => void) => () => void;
  onOpenMemoryTravel: (callback: () => void) => () => void;
  // File Diff
  getChangedFiles: (cwd: string) => Promise<string[]>;
  getFileTree: (cwd: string) => Promise<FileNode[]>;
  getFileDiff: (cwd: string, filePath: string) => Promise<FileDiffResult>;
  readFile: (filePath: string) => Promise<{ content: string; error: string | null }>;
  writeFile: (filePath: string, content: string) => Promise<{ success: boolean; error?: string }>;
  revertFile: (cwd: string, filePath: string) => Promise<{ success: boolean; error?: string }>;
  resolvePath: (cwd: string, target: string) => Promise<string | null>;
  getSessionTokens: (sessionId: string, tool: string) => Promise<TokenData>;
  getAllSessionTokens: () => Promise<SessionTokenEntry[]>;
  getSessionQuestions: (sessionId: string, tool: string) => Promise<QuestionEntry[]>;
  getSessionQADetail: (sessionId: string, tool: string, index: number) => Promise<QADetail | null>;
  getMostRecentSession: () => Promise<{ sessionId: string; tool: string } | null>;
  // Search Notes
  searchNotes: (query: string, limit?: number) => Promise<LearningNote[]>;
  // Memory
  loadMemories: (filters?: { project?: string; type?: string; includeSuperseded?: boolean }) => Promise<MemoryEntry[]>;
  searchMemories: (query: string, options?: { project?: string; type?: string; limit?: number; includeSuperseded?: boolean }) => Promise<MemoryEntry[]>;
  addMemory: (entry: Partial<MemoryEntry>) => Promise<{ memory: MemoryEntry | null; error?: string }>;
  updateMemory: (memoryId: string, updates: Partial<MemoryEntry>) => Promise<boolean>;
  deleteMemory: (memoryId: string) => Promise<boolean>;
  extractMemory: (params: { question: string; answer: string; config: APIConfig; projectName?: string }) => Promise<{ entries: MemoryEntry[]; projects?: string[]; error?: string }>;
  onMemoryGenerated: (callback: (memory: MemoryEntry) => void) => () => void;
  // MemoryDoc persistence
  loadMemoryDocs: () => Promise<MemoryDoc[]>;
  saveAllMemoryDocs: (params: { docs: MemoryDoc[] }) => Promise<boolean>;
  deleteMemoryDoc: (docId: string) => Promise<boolean>;
  // Config Interchange
  importConfig: (filePath: string) => Promise<{ userContent?: string; termpushContent?: string; sections?: { heading: string }[]; error?: string }>;
  exportConfig: (configKey: string, cwd: string, memories: MemoryEntry[], notes: LearningNote[], toolDocs: { method: string; path: string; description: string }[], projectInfo: { name?: string; stage?: string; stack?: string }) => Promise<{ ok: boolean; path?: string; error?: string }>;
  syncAllConfigs: (cwd: string, memories: MemoryEntry[], notes: LearningNote[], toolDocs: any[], projectInfo: any) => Promise<SyncResult[]>;
  readConfigFile: (configKey: string, cwd: string) => Promise<string>;
  getKnownConfigs: () => Promise<ConfigEntry[]>;
  onOpenConfigSync: (callback: () => void) => () => void;
  // Handoff
  buildHandoff: (params: HandoffParams) => Promise<string>;
  buildProjectState: (projectName: string) => Promise<string>;
}

interface Window {
  electronAPI: ElectronAPI;
}
