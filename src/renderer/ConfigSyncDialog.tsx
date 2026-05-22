import React, { useState, useEffect, useCallback } from 'react';

interface ConfigSyncDialogProps {
  open: boolean;
  memories: MemoryEntry[];
  notes: LearningNote[];
  projectCwd: string;
  apiConfig: APIConfig | null;
  onClose: () => void;
}

const TOOL_DOCS = [
  { method: 'POST', path: '/api/commands', description: '新增/覆盖自定义命令' },
  { method: 'GET', path: '/api/commands', description: '列出所有自定义命令' },
  { method: 'PUT', path: '/api/commands/:name', description: '覆盖指定自定义命令' },
  { method: 'DELETE', path: '/api/commands/:name', description: '删除自定义命令' },
  { method: 'POST', path: '/api/memory', description: '存入项目记忆' },
  { method: 'GET', path: '/api/memory?project=项目名', description: '查询项目记忆' },
  { method: 'GET', path: '/api/memory/search?q=关键词', description: '搜索记忆' },
  { method: 'PUT', path: '/api/memory/:id', description: '覆盖指定记忆' },
  { method: 'GET', path: '/api/notes/search?q=关键词', description: '搜索学习笔记' },
  { method: 'GET', path: '/api/project/state?project=项目名', description: '查询项目状态' },
  { method: 'POST', path: '/api/project/task', description: '更新任务状态' },
  { method: 'GET', path: '/api/config/export?format=claude-md', description: '导出配置' },
  { method: 'POST', path: '/api/config/sync', description: '同步所有配置' },
];

function ConfigSyncDialog({ open, memories, notes, projectCwd, apiConfig, onClose }: ConfigSyncDialogProps) {
  const [tab, setTab] = useState<'sync' | 'preview' | 'import'>('sync');
  const [results, setResults] = useState<SyncResult[]>([]);
  const [previewKey, setPreviewKey] = useState('claude-md-project');
  const [previewContent, setPreviewContent] = useState('');
  const [syncStatus, setSyncStatus] = useState('');
  const [importPath, setImportPath] = useState('');
  const [importResult, setImportResult] = useState<{ userContent?: string; termpushContent?: string; sections?: { heading: string }[]; error?: string } | null>(null);

  // Load preview when tab/previewKey changes
  useEffect(() => {
    if (!open || tab !== 'preview') return;
    window.electronAPI.readConfigFile(previewKey, projectCwd).then(content => {
      setPreviewContent(content || '(文件不存在 — 同步后将自动创建)');
    });
  }, [open, tab, previewKey, projectCwd]);

  const handleSyncAll = useCallback(async () => {
    setSyncStatus('同步中...');
    try {
      const activeMemories = memories.filter(m => m.status !== 'superseded');
      const recentNotes = notes.slice(-20);
      const res = await window.electronAPI.syncAllConfigs(projectCwd, activeMemories, recentNotes, TOOL_DOCS, {});
      setResults(res);
      const allOk = res.every((r: SyncResult) => r.ok);
      setSyncStatus(allOk ? '全部同步完成' : '部分同步失败');
    } catch (err: any) {
      setSyncStatus('同步失败: ' + (err.message || 'Unknown'));
    }
  }, [memories, notes, projectCwd]);

  const handleExportSingle = useCallback(async (configKey: string) => {
    setSyncStatus('导出中...');
    try {
      const activeMemories = memories.filter(m => m.status !== 'superseded');
      const recentNotes = notes.slice(-20);
      const res = await window.electronAPI.exportConfig(configKey, projectCwd, activeMemories, recentNotes, TOOL_DOCS, {});
      setSyncStatus(res.ok ? '导出成功: ' + res.path : '导出失败: ' + (res.error || 'Unknown'));
    } catch (err: any) {
      setSyncStatus('导出失败: ' + (err.message || 'Unknown'));
    }
  }, [memories, notes, projectCwd]);

  const handleImport = useCallback(async () => {
    if (!importPath.trim()) return;
    try {
      const result = await window.electronAPI.importConfig(importPath.trim());
      setImportResult(result);
    } catch (err: any) {
      setSyncStatus('导入失败: ' + (err.message || 'Unknown'));
    }
  }, [importPath]);

  if (!open) return null;

  const ConfigDetailPreview = ({ configKey }: { configKey: string }) => (
    <div className="config-detail">
      <p className="config-path-hint">
        {configKey === 'claude-md-global' ? '~/.claude/CLAUDE.md (全局)' :
         configKey === 'claude-md-project' ? '<项目>/CLAUDE.md' :
         configKey === 'agents-md' ? '<项目>/AGENTS.md' : configKey}
      </p>
      <pre className="config-preview-content">{previewContent.slice(0, 3000)}{previewContent.length > 3000 ? '\n\n... (truncated)' : ''}</pre>
    </div>
  );

  return (
    <div className="configsync-overlay" onClick={onClose}>
      <div className="configsync-dialog" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="configsync-header">
          <h3>🔄 配置互换</h3>
          <button className="configsync-close" onClick={onClose}>&times;</button>
        </div>

        {/* Tabs */}
        <div className="configsync-tabs">
          <button className={`configsync-tab ${tab === 'sync' ? 'active' : ''}`} onClick={() => setTab('sync')}>同步</button>
          <button className={`configsync-tab ${tab === 'preview' ? 'active' : ''}`} onClick={() => setTab('preview')}>预览</button>
          <button className={`configsync-tab ${tab === 'import' ? 'active' : ''}`} onClick={() => setTab('import')}>导入</button>
        </div>

        {/* Tab content */}
        <div className="configsync-body">
          {tab === 'sync' && (
            <div className="configsync-sync-section">
              <p className="configsync-desc">
                将 TermPusherPad 中的项目记忆和学习笔记注入到 CLAUDE.md 和 AGENTS.md 的
                <code>&lt;!-- TERMPUSHER_START --&gt;</code> 标记区域。
                已有文件的手写内容不会被覆盖。
              </p>

              <div className="configsync-config-list">
                <div className="configsync-config-item">
                  <div className="configsync-config-info">
                    <span className="configsync-config-name">📄 CLAUDE.md (全局)</span>
                    <span className="configsync-config-path">~/.claude/CLAUDE.md</span>
                  </div>
                  <button
                    className="configsync-export-btn"
                    onClick={() => handleExportSingle('claude-md-global')}
                  >导出</button>
                </div>
                <div className="configsync-config-item">
                  <div className="configsync-config-info">
                    <span className="configsync-config-name">📄 CLAUDE.md (项目)</span>
                    <span className="configsync-config-path">{projectCwd}/CLAUDE.md</span>
                  </div>
                  <button
                    className="configsync-export-btn"
                    onClick={() => handleExportSingle('claude-md-project')}
                  >导出</button>
                </div>
                <div className="configsync-config-item">
                  <div className="configsync-config-info">
                    <span className="configsync-config-name">📄 AGENTS.md</span>
                    <span className="configsync-config-path">{projectCwd}/AGENTS.md</span>
                  </div>
                  <button
                    className="configsync-export-btn"
                    onClick={() => handleExportSingle('agents-md')}
                  >导出</button>
                </div>
              </div>

              <button className="configsync-sync-all-btn" onClick={handleSyncAll}>
                🔄 全部同步
              </button>

              {syncStatus && <div className="configsync-status">{syncStatus}</div>}

              {results.length > 0 && (
                <div className="configsync-results">
                  {results.map(r => (
                    <div key={r.key} className={`configsync-result-item ${r.ok ? 'ok' : 'fail'}`}>
                      <span className="configsync-result-key">{r.key}</span>
                      <span className="configsync-result-status">{r.ok ? '✅' : '❌'}</span>
                      <span className="configsync-result-path">{r.path}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'preview' && (
            <div className="configsync-preview-section">
              <select
                className="configsync-preview-select"
                value={previewKey}
                onChange={e => setPreviewKey(e.target.value)}
              >
                <option value="claude-md-global">CLAUDE.md (全局)</option>
                <option value="claude-md-project">CLAUDE.md (项目)</option>
                <option value="agents-md">AGENTS.md</option>
              </select>
              <ConfigDetailPreview configKey={previewKey} />
            </div>
          )}

          {tab === 'import' && (
            <div className="configsync-import-section">
              <p className="configsync-desc">
                从已有的 CLAUDE.md 或 AGENTS.md 文件中导入内容。
                TermPusher 会解析文件结构，提取用户手写部分和 TERMPUSHER 注入部分。
              </p>
              <div className="configsync-import-row">
                <input
                  className="configsync-import-input"
                  placeholder="文件路径，如 C:\Users\xxx\.claude\CLAUDE.md"
                  value={importPath}
                  onChange={e => setImportPath(e.target.value)}
                />
                <button className="configsync-import-btn" onClick={handleImport}>导入</button>
              </div>
              {importResult && (
                <div className="configsync-import-result">
                  {importResult.error ? (
                    <div className="configsync-import-error">错误: {importResult.error}</div>
                  ) : (
                    <>
                      <div className="configsync-import-sections">
                        <strong>检测到 {importResult.sections?.length || 0} 个章节:</strong>
                        {(importResult.sections || []).map((s, i) => (
                          <span key={i} className="configsync-import-tag">## {s.heading}</span>
                        ))}
                      </div>
                      {importResult.termpushContent && (
                        <div className="configsync-import-termpush">
                          <strong>已有 TERMPUSHER 内容:</strong>
                          <pre>{importResult.termpushContent.slice(0, 500)}</pre>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default ConfigSyncDialog;
