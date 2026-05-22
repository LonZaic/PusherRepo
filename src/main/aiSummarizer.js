const PROVIDER_PRESETS = {
  anthropic: {
    name: 'Anthropic (Claude)',
    model: 'claude-sonnet-4-20250514',
    baseUrl: 'https://api.anthropic.com/v1/messages',
  },
  openai: {
    name: 'OpenAI (GPT)',
    model: 'gpt-4o',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
  },
  deepseek: {
    name: 'DeepSeek',
    model: 'deepseek-chat',
    baseUrl: 'https://api.deepseek.com/v1/chat/completions',
  },
  zhipu: {
    name: '智谱 GLM',
    model: 'glm-4-flash',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
  },
  qwen: {
    name: '通义千问 (Qwen)',
    model: 'qwen-turbo',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  },
  kimi: {
    name: '月之暗面 (Kimi)',
    model: 'moonshot-v1-8k',
    baseUrl: 'https://api.moonshot.cn/v1/chat/completions',
  },
  doubao: {
    name: '豆包 (Doubao)',
    model: 'doubao-lite-128k',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
  },
};

const MAX_ANSWER_LENGTH = 8000;
const TIMEOUT_MS = 30000;

function isAnthropicEndpoint(baseUrl) {
  return baseUrl && baseUrl.includes('api.anthropic.com');
}

async function summarizeQA({ question, answer, config }) {
  const apiKey = config && config.apiKey;
  const model = (config && config.model) || 'gpt-4o';
  const baseUrl = (config && config.baseUrl) || '';

  if (!apiKey) {
    return { error: 'Please configure an API key in Settings' };
  }
  if (!baseUrl) {
    return { error: 'Please configure a Base URL in Settings' };
  }

  const truncatedAnswer = answer.length > MAX_ANSWER_LENGTH
    ? answer.slice(0, MAX_ANSWER_LENGTH) + '\n...[truncated]'
    : answer;

  const systemPrompt = 'You are a note-taking assistant. Summarize terminal Q&A interactions into concise learning notes.';

  const userPrompt = `Given this terminal interaction:
Question (command): ${question}
Answer (AI/tool output): ${truncatedAnswer}

Generate a learning note in JSON format with these fields:
- title: A concise descriptive title (max 60 characters)
- summary: 2-4 sentence summary of the most important learnings, insights, or solutions
- tags: 2-4 relevant keyword tags (e.g., "git", "react", "debugging", "cli")

Respond with ONLY valid JSON, no other text.`;

  let headers;
  let requestBody;

  if (isAnthropicEndpoint(baseUrl)) {
    headers = {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    };
    requestBody = JSON.stringify({
      model,
      max_tokens: 500,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    });
  } else {
    headers = {
      'Authorization': 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
    };
    requestBody = JSON.stringify({
      model,
      max_tokens: 500,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const response = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: requestBody,
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return { error: 'Invalid API key. Check your key in Settings.' };
      }
      if (response.status === 429) {
        return { error: 'Rate limited. Wait a moment and try again.' };
      }
      const text = await response.text().catch(() => '');
      return { error: 'API error (HTTP ' + response.status + '): ' + (text || response.statusText) };
    }

    const data = await response.json();

    let content;
    if (isAnthropicEndpoint(baseUrl)) {
      content = data.content && data.content[0] && data.content[0].text;
    } else {
      content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    }

    if (!content || !content.trim()) {
      return { error: 'Empty response from AI' };
    }

    try {
      const cleaned = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const parsed = JSON.parse(cleaned);
      return {
        title: String(parsed.title || '').slice(0, 60),
        summary: String(parsed.summary || parsed.title || content),
        tags: Array.isArray(parsed.tags) ? parsed.tags.map(String) : [],
      };
    } catch (_parseErr) {
      return {
        title: (question || 'Note').slice(0, 60),
        summary: content.trim(),
        tags: [],
      };
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      return { error: 'Request timed out after ' + TIMEOUT_MS / 1000 + 's' };
    }
    return { error: 'Network error: ' + (err.message || 'Unknown error') };
  }
}

async function extractMemoryFromQA({ question, answer, config, projectName }) {
  const apiKey = config && config.apiKey;
  const model = (config && config.model) || 'gpt-4o';
  const baseUrl = (config && config.baseUrl) || '';

  if (!apiKey) return { error: 'Please configure an API key in Settings' };
  if (!baseUrl) return { error: 'Please configure a Base URL in Settings' };

  const truncatedAnswer = answer.length > 8000
    ? answer.slice(0, 8000) + '\n...[truncated]'
    : answer;

  const systemPrompt = `You are a project memory extractor. Analyze terminal AI Q&A interactions and extract structured project knowledge.

For each piece of knowledge found, classify it into one of these types:
- task_state: What is currently being worked on, what's done, what's blocked
- design_decision: Why something was designed a certain way, what alternatives were rejected
- truth_source: Which files/data are the authoritative source of truth
- user_preference: What style/approach the user prefers or dislikes

IMPORTANT RULES:
1. Only extract information that is EXPLICITLY stated. Do not guess.
2. If the user corrects or contradicts previous information, mark the old one with "replaces" hint.
3. Each entry must be ONE sentence.
4. Add a confidence rating (high/medium/low).
5. For task_state entries, add tags like "done", "blocked", "in_progress".
6. Mark importance 1-5: 5=critical project knowledge, 1=minor detail.

PROJECT IDENTIFICATION:
Also identify which software project(s) the user and AI are actively working on or discussing.
- A "project" is a distinct codebase, application, or software system being worked on.
- Return clean, human-readable project names (e.g., "Front Builder", "Dashboard API").
  Do NOT return full file paths like "C:\\Users\\...\\Front Builder".
  Do NOT return generic folder names like "Downloads", "Desktop", "Documents", "src", "projects".
- Only identify a project when there is clear contextual evidence that the user
  is coding, debugging, making design decisions, or discussing implementation details.
- If multiple distinct projects are discussed, list all of them.
- If no project can be confidently identified, return an empty array.
- Be conservative: false positives are worse than missing a project.`;

  const userPrompt = `Analyze this terminal Q&A interaction${projectName ? ' for project "' + projectName + '"' : ''}:

Question (user command): ${question}
Answer (AI response): ${truncatedAnswer}

Extract structured project knowledge AND identify project(s) being discussed. Return ONLY valid JSON with this format:
{
  "entries": [
    {
      "type": "task_state|design_decision|truth_source|user_preference",
      "content": "One-sentence factual statement",
      "tags": ["tag1", "tag2"],
      "importance": 3,
      "confidence": "high|medium|low",
      "replaces_hint": null or "brief description of what this contradicts or replaces"
    }
  ],
  "projects": ["Project Name 1", "Project Name 2"]
}

If nothing worth remembering is found, return { "entries": [], "projects": [] }.
If no project is identifiable with confidence, use "projects": [].`;

  let headers, requestBody;

  if (isAnthropicEndpoint(baseUrl)) {
    headers = {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    };
    requestBody = JSON.stringify({
      model,
      max_tokens: 800,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    });
  } else {
    headers = {
      'Authorization': 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
    };
    requestBody = JSON.stringify({
      model,
      max_tokens: 800,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const response = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: requestBody,
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return { error: 'Invalid API key' };
      }
      const text = await response.text().catch(() => '');
      return { error: 'API error (HTTP ' + response.status + '): ' + (text || response.statusText) };
    }

    const data = await response.json();

    let content;
    if (isAnthropicEndpoint(baseUrl)) {
      content = data.content && data.content[0] && data.content[0].text;
    } else {
      content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    }

    if (!content || !content.trim()) {
      return { entries: [], projects: [] };
    }

    try {
      const cleaned = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const parsed = JSON.parse(cleaned);
      const entries = (parsed.entries || []).map(e => ({
        type: e.type || 'task_state',
        content: String(e.content || '').slice(0, 200),
        tags: Array.isArray(e.tags) ? e.tags.map(String) : [],
        importance: Math.min(5, Math.max(1, parseInt(e.importance) || 3)),
        confidence: e.confidence || 'medium',
        replaces_hint: e.replaces_hint || null,
      }));
      const projects = Array.isArray(parsed.projects)
        ? parsed.projects
            .filter(p => typeof p === 'string' && p.trim().length > 0)
            .map(p => p.trim().slice(0, 100))
        : [];
      return { entries, projects, error: null };
    } catch (_parseErr) {
      return { entries: [], projects: [], error: null };
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      return { error: 'Request timed out after ' + TIMEOUT_MS / 1000 + 's' };
    }
    return { error: 'Network error: ' + (err.message || 'Unknown error') };
  }
}

module.exports = { summarizeQA, extractMemoryFromQA, PROVIDER_PRESETS };
