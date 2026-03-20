const express = require('express');
const axios = require('axios');
require('dotenv').config();

const app = express();
app.use(express.json());

const BASE_URL = process.env.BACKLOG_BASE_URL || '';
const API_KEY = process.env.BACKLOG_API_KEY || '';
const DEFAULT_PROJECT = process.env.BACKLOG_PROJECT_KEY || '';

console.log('[backlog-mcp] config:', { baseUrlSet: !!BASE_URL, defaultProject: DEFAULT_PROJECT || '<none>' });

async function backlogGet(path, params = {}) {
  const url = `${BASE_URL.replace(/\/$/, '')}/api/v2/${path}`;
  console.log('[backlogGet] GET', url, 'params=', params, 'apiKeyPresent=', !!API_KEY);

  // If caller provided a project identifier in params, log it explicitly for debug
  try {
    const projectIdParam = params && (params['projectId[]'] !== undefined ? params['projectId[]'] : (params.projectId !== undefined ? params.projectId : params.projectIdOrKey));
    if (projectIdParam !== undefined && projectIdParam !== null) {
      console.log('[backlogGet] project identifier in params:', projectIdParam);
    } else {
      // also check if path contains a projects/<key_or_id> element
      const m = String(path).match(/^projects\/([^\/]+)/);
      if (m) console.log('[backlogGet] project identifier in path:', m[1]);
    }
  } catch (e) {
    console.error('[backlogGet] error while extracting project id for log', String(e));
  }
  try {
    const resp = await axios.get(url, { params: { ...params, apiKey: API_KEY } });
    console.log('[backlogGet] status', resp.status);
    return resp.data;
  } catch (err) {
    if (err && err.response) {
      console.error('[backlogGet] error response', {
        status: err.response.status,
        data: err.response.data,
      });
    } else {
      console.error('[backlogGet] request error', String(err));
    }
    throw err;
  }
}

async function fetchAllIssues(projectKeyOrId) {
  console.log('[fetchAllIssues] projectKeyOrId=', projectKeyOrId);
  const perPage = 100;
  let offset = 1;
  const all = [];

  // Resolve project numeric ID if a project key was provided
  let projectId = null;
  if (projectKeyOrId == null) {
    throw new Error('projectKeyOrId is required');
  }
  if (/^\d+$/.test(String(projectKeyOrId))) {
    projectId = Number(projectKeyOrId);
    console.log('[fetchAllIssues] using numeric projectId=', projectId);
  } else {
    try {
      const proj = await backlogGet(`projects/${encodeURIComponent(projectKeyOrId)}`);
      projectId = proj && proj.id;
      console.log('[fetchAllIssues] resolved project id:', projectId);
      // Log full project info JSON for debugging permissions and metadata
      try {
        console.log('[fetchAllIssues] project info:', proj);
      } catch (e) {
        console.log('[fetchAllIssues] project info (stringified):', JSON.stringify(proj));
      }
    } catch (err) {
      console.error('[fetchAllIssues] cannot resolve project', projectKeyOrId, err && err.response ? err.response.data : String(err));
      throw err;
    }
  }

  if (!projectId) {
    throw new Error('Unable to resolve project id for ' + projectKeyOrId);
  }

  while (true) {
    // Backlog expects numeric projectId (array) for filtering issues
    const params = { 'projectId[]': projectId, count: perPage, offset };
    let data;
    try {
      data = await backlogGet('issues', params);
    } catch (err) {
      console.error('[fetchAllIssues] error when fetching issues', err && err.response ? err.response.data : String(err));
      throw err;
    }
    if (!Array.isArray(data) || data.length === 0) break;
    all.push(...data);
    if (data.length < perPage) break;
    offset += data.length;
  }
  return all;
}

function extractProjectKey(text) {
  const m = text.match(/dự án\s+([A-Za-z0-9_-]+)/i);
  if (m) return m[1];
  const m2 = text.match(/\b([A-Z]{2,}[A-Z0-9_-]*)\b/);
  if (m2) return m2[1];
  return DEFAULT_PROJECT || null;
}

function extractIssueKey(text) {
  const m = text.match(/\b([A-Z0-9]+-\d+)\b/i);
  return m ? m[1].toUpperCase() : null;
}

// Rule-based intent parser (English + Vietnamese)
function parseIntent(text) {
  const s = String(text || '').trim();
  const patterns = [
    // Get issue (English)
    { regex: /\b(?:show|display|get|fetch)\b.*\b(?:issue|ticket)\b.*\b([A-Z0-9]+-\d+)\b/i, intent: 'get_issue', issueGroup: 1 },
    // Get issue (Vietnamese)
    { regex: /\b(?:hiển thị|lấy|xem|mở|cho tôi xem)\b.*\b(?:issue|ticket|báo lỗi)\b.*\b([A-Z0-9]+-\d+)\b/i, intent: 'get_issue', issueGroup: 1 },
    // Fallback: any explicit issue key
    { regex: /\b([A-Z0-9]+-\d+)\b/i, intent: 'get_issue', issueGroup: 1 },

    // Count bugs (English)
    { regex: /\bhow many\b.*\b(?:bugs|issues)\b.*\b(?:in|for)\b.*(?:project\s+)?([A-Za-z0-9_-]+)\b/i, intent: 'count_bugs', projectGroup: 1 },
    { regex: /\b(?:project)\s*[:#]?\s*([A-Za-z0-9_-]+).*\b(?:how many|bugs|issues)\b/i, intent: 'count_bugs', projectGroup: 1 },

    // Count bugs (Vietnamese)
    { regex: /dự án\s+([A-Za-z0-9_-]+).*(?:còn bao nhiêu|còn lại bao nhiêu|còn|có bao nhiêu|bao nhiêu).*?(?:bug|lỗi|issue|issues|bugs)?/i, intent: 'count_bugs', projectGroup: 1 },
    { regex: /(?:bao nhiêu|có bao nhiêu)\s*(?:bug|lỗi|issue|issues)\s*(?:trong|ở|của)\s*(?:dự án\s*)?([A-Za-z0-9_-]+)/i, intent: 'count_bugs', projectGroup: 1 },
    { regex: /(?:dự án|project)\s*([A-Za-z0-9_-]+).*\b(?:bug|lỗi)\b/i, intent: 'count_bugs', projectGroup: 1 },
  ];

  for (const p of patterns) {
    const m = s.match(p.regex);
    if (m) {
      const project = p.projectGroup ? m[p.projectGroup] : null;
      const issue = p.issueGroup ? m[p.issueGroup] : null;
      return { intent: p.intent, project: project || null, issue: issue || null };
    }
  }

  // Fallbacks
  const issueKey = extractIssueKey(s);
  if (issueKey) return { intent: 'get_issue', issue: issueKey };
  if (/(bug|lỗi)/i.test(s)) {
    const project = extractProjectKey(s);
    return { intent: 'count_bugs', project };
  }
  return { intent: null };
}

app.get('/', (req, res) => {
  res.json({ ok: true, service: 'backlog-mcp' });
});

app.post('/nl-query', async (req, res) => {
  const { text } = req.body || {};
  if (!text) return res.status(400).json({ error: 'text required' });
  const lower = text.toLowerCase();
  console.log('[nl-query] incoming text:', text);

  try {
    const parsed = parseIntent(text);
    console.log('[nl-query] parsed intent:', parsed);

    if (parsed && parsed.intent === 'get_issue' && parsed.issue) {
      const issueKey = parsed.issue;
      let issue;
      try {
        issue = await backlogGet(`issues/${encodeURIComponent(issueKey)}`);
      } catch (err) {
        console.error('[nl-query] error fetching issue', issueKey, err && err.response ? err.response.data : String(err));
        return res.status(500).json({ error: 'Lỗi khi gọi Backlog API', details: err && err.response ? err.response.data : String(err) });
      }
      return res.json({ intent: 'get_issue', issue });
    }

    if (parsed && parsed.intent === 'count_bugs') {
      const projectKey = parsed.project || extractProjectKey(text);
      console.log('[nl-query] project resolved for count_bugs:', projectKey);
      if (!projectKey) return res.status(400).json({ error: 'Không tìm thấy project key (thêm BACKLOG_PROJECT_KEY env để mặc định)' });
      const issues = await fetchAllIssues(projectKey);
      const bugs = issues.filter(i => i.issueType && /bug|lỗi|bug/i.test(i.issueType.name || ''));
      return res.json({ intent: 'count_bugs', project: projectKey, count: bugs.length, sample: bugs.slice(0, 10) });
    }

    return res.status(400).json({ error: 'Không hiểu yêu cầu. Ví dụ: "dự án FMS còn bao nhiêu bug?" hoặc "hiển thị thông tin của issue XYZ-001"' });
  } catch (err) {
    console.error(err && err.response ? err.response.data : err);
    return res.status(500).json({ error: 'Lỗi khi gọi Backlog API', details: err && err.response ? err.response.data : String(err) });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`backlog-mcp listening on http://localhost:${PORT}`);
});
