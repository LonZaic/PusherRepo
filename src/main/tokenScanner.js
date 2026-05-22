const fs = require('fs');
const path = require('path');
const os = require('os');

const HOME = os.homedir();
const USD_TO_CNY = 7.25;

// Pricing table — USD per million tokens
// Cache pricing: Anthropic charges cache_read at 10% and cache_write at 125% of input price.
// DeepSeek and OpenAI may differ; we default to Anthropic's cache ratio unless known otherwise.
const MODEL_PRICING = {
  'claude-opus-4':    { input: 15,  output: 75,  provider: 'Anthropic', cacheRead: 0.10, cacheWrite: 1.25 },
  'claude-opus':      { input: 15,  output: 75,  provider: 'Anthropic', cacheRead: 0.10, cacheWrite: 1.25 },
  'claude-sonnet-4':  { input: 3,   output: 15,  provider: 'Anthropic', cacheRead: 0.10, cacheWrite: 1.25 },
  'claude-sonnet':    { input: 3,   output: 15,  provider: 'Anthropic', cacheRead: 0.10, cacheWrite: 1.25 },
  'claude-haiku-4':   { input: 0.8, output: 4,   provider: 'Anthropic', cacheRead: 0.10, cacheWrite: 1.25 },
  'claude-haiku':     { input: 0.8, output: 4,   provider: 'Anthropic', cacheRead: 0.10, cacheWrite: 1.25 },
  'deepseek-v4':      { input: 0.55, output: 2.19, provider: 'DeepSeek',  cacheRead: 0.10, cacheWrite: 1.25 },
  'deepseek-r1':      { input: 0.55, output: 2.19, provider: 'DeepSeek',  cacheRead: 0.10, cacheWrite: 1.25 },
  'deepseek-chat':    { input: 0.14, output: 0.28, provider: 'DeepSeek',  cacheRead: 0.10, cacheWrite: 1.25 },
  'gpt-4o':           { input: 2.5,  output: 10,   provider: 'OpenAI',   cacheRead: 0.50, cacheWrite: 1.00 },
  'gpt-4':            { input: 30,   output: 60,   provider: 'OpenAI',   cacheRead: 0.50, cacheWrite: 1.00 },
  'gpt-3.5':          { input: 0.5,  output: 1.5,  provider: 'OpenAI',   cacheRead: 0.50, cacheWrite: 1.00 },
  'o3':               { input: 10,   output: 40,   provider: 'OpenAI',   cacheRead: 0.50, cacheWrite: 1.00 },
  'o1':               { input: 15,   output: 60,   provider: 'OpenAI',   cacheRead: 0.50, cacheWrite: 1.00 },
};

const DEFAULT_PRICING = { input: 1, output: 5, provider: 'Unknown', cacheRead: 0.10, cacheWrite: 1.25 };

function getPricing(model) {
  if (!model) return DEFAULT_PRICING;
  const key = model.toLowerCase();
  if (MODEL_PRICING[key]) return MODEL_PRICING[key];
  for (const [prefix, pricing] of Object.entries(MODEL_PRICING)) {
    if (key.startsWith(prefix)) return pricing;
  }
  return DEFAULT_PRICING;
}

function listDirSafe(dirPath) {
  try { return fs.readdirSync(dirPath); } catch { return []; }
}

function findCcJsonl(sessionId) {
  const projectsDir = path.join(HOME, '.claude', 'projects');
  const projectDirs = listDirSafe(projectsDir);
  for (const dirName of projectDirs) {
    const candidate = path.join(projectsDir, dirName, sessionId + '.jsonl');
    try { if (fs.statSync(candidate)) return candidate; } catch { /* */ }
  }
  return null;
}

function extractFirstQuestion(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const lines = raw.split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);
        if (entry.type === 'user' && !entry.isMeta) {
          const msg = entry.message;
          if (!msg || msg.role !== 'user') continue;
          let text = '';
          if (typeof msg.content === 'string') text = msg.content.trim();
          else if (Array.isArray(msg.content)) {
            for (const block of msg.content) {
              if (block.type === 'text' && block.text) { text = block.text.trim(); break; }
            }
          }
          if (text) {
            // Remove command prefix noise like <command-name> etc.
            const clean = text.replace(/<[^>]+>/g, '').trim();
            return clean || text.slice(0, 100);
          }
        }
      } catch { /* */ }
    }
  } catch { /* */ }
  return null;
}

function scanClaudeCodeTokens(filePath) {
  const stats = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, models: {} };
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const lines = raw.split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);
        if (entry.type !== 'assistant') continue;
        const msg = entry.message;
        if (!msg || !msg.usage) continue;
        const model = msg.model || 'unknown';
        const input = msg.usage.input_tokens || 0;
        const output = msg.usage.output_tokens || 0;
        const cacheRead = msg.usage.cache_read_input_tokens || 0;
        const cacheWrite = msg.usage.cache_creation_input_tokens || 0;
        stats.inputTokens += input;
        stats.outputTokens += output;
        stats.cacheReadTokens += cacheRead;
        stats.cacheWriteTokens += cacheWrite;
        if (!stats.models[model]) {
          stats.models[model] = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
        }
        stats.models[model].inputTokens += input;
        stats.models[model].outputTokens += output;
        stats.models[model].cacheReadTokens += cacheRead;
        stats.models[model].cacheWriteTokens += cacheWrite;
      } catch { /* */ }
    }
  } catch { /* */ }
  return stats;
}

function computeCosts(stats) {
  let totalCost = 0;
  const modelCosts = {};
  for (const [model, tokens] of Object.entries(stats.models)) {
    const pricing = getPricing(model);
    // Cache-aware cost: regular input, cache write (1.25x), cache read (0.1x)
    const regularInput = Math.max(0, tokens.inputTokens - (tokens.cacheReadTokens || 0) - (tokens.cacheWriteTokens || 0));
    const cost = (regularInput / 1e6) * pricing.input +
                 ((tokens.cacheWriteTokens || 0) / 1e6) * pricing.input * (pricing.cacheWrite || 1.25) +
                 ((tokens.cacheReadTokens || 0) / 1e6) * pricing.input * (pricing.cacheRead || 0.10) +
                 (tokens.outputTokens / 1e6) * pricing.output;
    modelCosts[model] = {
      inputTokens: tokens.inputTokens, outputTokens: tokens.outputTokens,
      cacheReadTokens: tokens.cacheReadTokens || 0,
      cacheWriteTokens: tokens.cacheWriteTokens || 0,
      inputPrice: pricing.input, outputPrice: pricing.output,
      provider: pricing.provider, cost,
    };
    totalCost += cost;
  }
  return { totalCost, modelCosts };
}

function scanSessionTokens(sessionId, tool) {
  if (tool === 'cc') {
    const filePath = findCcJsonl(sessionId);
    if (!filePath) return { inputTokens: 0, outputTokens: 0, totalTokens: 0, cost: 0, costCny: 0, models: {}, error: 'not found' };
    const stats = scanClaudeCodeTokens(filePath);
    const { totalCost, modelCosts } = computeCosts(stats);
    return {
      inputTokens: stats.inputTokens, outputTokens: stats.outputTokens,
      totalTokens: stats.inputTokens + stats.outputTokens,
      cost: Math.round(totalCost * 10000) / 10000,
      costCny: Math.round(totalCost * USD_TO_CNY * 100) / 100,
      models: modelCosts,
    };
  }
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0, cost: 0, costCny: 0, models: {} };
}

/**
 * Scan ALL sessions across all tools with token data and first question.
 * Returns a flat array of enriched session entries for the jump bar.
 */
function scanAllSessionTokens(sessions) {
  const { scanAllSessions } = require('./sessionScanner');
  const all = scanAllSessions();
  const results = [];

  for (const tool of ['cc', 'codex', 'reasonix']) {
    const list = all[tool] || [];
    for (const s of list) {
      const entry = {
        id: s.id,
        tool: s.tool,
        toolName: s.toolName,
        title: s.title || s.id.slice(0, 8),
        question: '',
        projectPath: s.projectPath || s.cwd || '',
        cwd: s.cwd || '',
        inputTokens: 0, outputTokens: 0, totalTokens: 0,
        costUsd: 0, costCny: 0,
        model: '',
        provider: '',
      };

      if (tool === 'cc') {
        const filePath = findCcJsonl(s.id);
        if (filePath) {
          const q = extractFirstQuestion(filePath);
          if (q) entry.question = q;
          const stats = scanClaudeCodeTokens(filePath);
          const { totalCost, modelCosts } = computeCosts(stats);
          entry.inputTokens = stats.inputTokens;
          entry.outputTokens = stats.outputTokens;
          entry.totalTokens = stats.inputTokens + stats.outputTokens;
          entry.costUsd = Math.round(totalCost * 10000) / 10000;
          entry.costCny = Math.round(totalCost * USD_TO_CNY * 100) / 100;
          // Pick main model
          let maxT = 0;
          for (const [m, d] of Object.entries(modelCosts)) {
            const t = d.inputTokens + d.outputTokens;
            if (t > maxT) { maxT = t; entry.model = m; entry.provider = d.provider; }
          }
        }
      }

      results.push(entry);
    }
  }

  // Sort by token count desc
  results.sort((a, b) => b.totalTokens - a.totalTokens);
  return results;
}

/**
 * Scan a single session's JSONL and return per-question entries.
 * Each entry represents one user→assistant exchange with token/cost data.
 */
function scanSessionQuestions(sessionId, tool) {
  if (tool !== 'cc') return [];

  const filePath = findCcJsonl(sessionId);
  if (!filePath) return [];

  const entries = [];
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const lines = raw.split('\n');

    let currentQuestion = null;
    let currentInputTokens = 0;
    let currentOutputTokens = 0;
    let currentModel = '';
    let currentProvider = '';
    let index = 0;

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);

        if (entry.type === 'user' && !entry.isMeta) {
          // Save previous Q&A pair
          if (currentQuestion && (currentInputTokens > 0 || currentOutputTokens > 0)) {
            const totalTokens = currentInputTokens + currentOutputTokens;
            const { totalCost } = computeCosts({
              inputTokens: currentInputTokens,
              outputTokens: currentOutputTokens,
              models: currentModel ? { [currentModel]: { inputTokens: currentInputTokens, outputTokens: currentOutputTokens } } : {},
            });
            
            // Create display text: first line or first 60 chars, normalized
            let displayText = currentQuestion;
            const firstLine = displayText.split(/[\r\n]/)[0];
            if (firstLine.length > 60) {
              displayText = firstLine.slice(0, 57) + '...';
            } else if (firstLine.length > 0) {
              displayText = firstLine;
            } else {
              displayText = displayText.slice(0, 57) + '...';
            }
            
            entries.push({
              index,
              question: displayText,
              fullQuestion: currentQuestion,
              inputTokens: currentInputTokens,
              outputTokens: currentOutputTokens,
              totalTokens,
              costCny: Math.round(totalCost * USD_TO_CNY * 100) / 100,
              model: currentModel,
              provider: currentProvider,
            });
            index++;
          }

          // Start new question
          const msg = entry.message;
          let text = '';
          let isToolResult = false;
          if (msg) {
            if (typeof msg.content === 'string') text = msg.content.trim();
            else if (Array.isArray(msg.content)) {
              let hadText = false;
              for (const block of msg.content) {
                if (block.type === 'tool_result') isToolResult = true;
                if (block.type === 'text' && block.text) { text = block.text.trim(); hadText = true; break; }
              }
              // If array has tool_result blocks but no text block, skip — it's not a real question
              if (isToolResult && !hadText) {
                currentQuestion = null;
                continue;
              }
            }
          }
          const clean = text.replace(/<[^>]+>/g, '').trim();
          currentQuestion = clean || text.slice(0, 100) || '(command)';
          currentInputTokens = 0;
          currentOutputTokens = 0;
          currentModel = '';
          currentProvider = '';
        } else if (entry.type === 'assistant' && currentQuestion) {
          const msg = entry.message;
          if (msg && msg.usage) {
            currentInputTokens += msg.usage.input_tokens || 0;
            currentOutputTokens += msg.usage.output_tokens || 0;
            if (!currentModel && msg.model) {
              currentModel = msg.model;
              const pricing = getPricing(msg.model);
              currentProvider = pricing.provider;
            }
          }
        }
      } catch { /* skip malformed lines */ }
    }

    // Save last Q&A pair
    if (currentQuestion && (currentInputTokens > 0 || currentOutputTokens > 0)) {
      const totalTokens = currentInputTokens + currentOutputTokens;
      const { totalCost } = computeCosts({
        inputTokens: currentInputTokens,
        outputTokens: currentOutputTokens,
        models: currentModel ? { [currentModel]: { inputTokens: currentInputTokens, outputTokens: currentOutputTokens } } : {},
      });
      entries.push({
        index,
        question: currentQuestion.length > 60 ? currentQuestion.slice(0, 57) + '...' : currentQuestion,
        fullQuestion: currentQuestion,
        inputTokens: currentInputTokens,
        outputTokens: currentOutputTokens,
        totalTokens,
        costCny: Math.round(totalCost * USD_TO_CNY * 100) / 100,
        model: currentModel,
        provider: currentProvider,
      });
    }
  } catch { /* */ }

  return entries;
}

/**
 * Find the most recent Claude Code session across all project directories.
 * This is the most robust approach — doesn't depend on matching cwd.
 */
function findMostRecentSession() {
  const ccProjectsDir = path.join(HOME, '.claude', 'projects');
  const projectDirs = listDirSafe(ccProjectsDir);
  let best = null;
  let bestTime = 0;

  for (const dirName of projectDirs) {
    const dirPath = path.join(ccProjectsDir, dirName);
    try {
      if (!fs.statSync(dirPath).isDirectory()) continue;
    } catch { continue; }
    const files = listDirSafe(dirPath).filter(f => f.endsWith('.jsonl'));
    for (const file of files) {
      const fp = path.join(dirPath, file);
      try {
        const st = fs.statSync(fp);
        if (st.size < 200) continue; // too small to have questions
        if (st.mtimeMs > bestTime) {
          bestTime = st.mtimeMs;
          best = { sessionId: file.replace('.jsonl', ''), tool: 'cc' };
        }
      } catch { /* */ }
    }
  }
  return best;
}

function readJsonSafe(filePath) {

  return best;
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

/**
 * Get the full question and answer for a specific Q&A pair by index.
 * Returns { index, question, answer, model, inputTokens, outputTokens } or null.
 */
function scanSessionQADetail(sessionId, tool, questionIndex) {
  if (tool !== 'cc') return null;
  const filePath = findCcJsonl(sessionId);
  if (!filePath) return null;

  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const lines = raw.split('\n');

    let currentQuestion = null;
    let answerParts = [];
    let qIndex = -1;
    let detail = null;

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);

        if (entry.type === 'user' && !entry.isMeta) {
          // Check if previous Q&A was the target
          if (currentQuestion !== null && qIndex === questionIndex) {
            detail = {
              index: questionIndex,
              question: currentQuestion,
              answer: answerParts.join('\n').trim(),
            };
            break;
          }

          // Start new question
          const msg = entry.message;
          let text = '';
          let isToolResult = false;
          if (msg) {
            if (typeof msg.content === 'string') text = msg.content.trim();
            else if (Array.isArray(msg.content)) {
              let hadText = false;
              for (const block of msg.content) {
                if (block.type === 'tool_result') isToolResult = true;
                if (block.type === 'text' && block.text) { text = block.text.trim(); hadText = true; break; }
              }
              if (isToolResult && !hadText) {
                currentQuestion = null;
                continue;
              }
            }
          }
          const clean = text.replace(/<[^>]+>/g, '').trim();
          currentQuestion = clean || '(command)';
          qIndex++;
          answerParts = [];
        } else if (entry.type === 'assistant' && currentQuestion !== null) {
          const msg = entry.message;
          if (msg) {
            const content = msg.content;
            if (typeof content === 'string') {
              answerParts.push(content);
            } else if (Array.isArray(content)) {
              for (const block of content) {
                if (block.type === 'text' && block.text) {
                  answerParts.push(block.text);
                }
              }
            }
          }
        }
      } catch { /* skip */ }
    }

    // Check the last question
    if (detail === null && currentQuestion !== null && qIndex === questionIndex) {
      detail = {
        index: questionIndex,
        question: currentQuestion,
        answer: answerParts.join('\n').trim(),
      };
    }

    return detail || null;
  } catch {
    return null;
  }
}

module.exports = { scanSessionTokens, scanAllSessionTokens, scanSessionQuestions, scanSessionQADetail, findMostRecentSession, findCcJsonl, scanClaudeCodeTokens, computeCosts, getPricing, USD_TO_CNY };
