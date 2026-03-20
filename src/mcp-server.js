#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import axios from "axios";
import dotenv from "dotenv";
import { readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

dotenv.config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = resolve(__dirname, "..", "backlog-instances.json");

// ── Load instances ──────────────────────────────────────────────────
function loadInstances() {
  if (existsSync(CONFIG_PATH)) {
    const raw = JSON.parse(readFileSync(CONFIG_PATH, "utf-8"));
    const result = {};
    for (const [key, inst] of Object.entries(raw.instances || {})) {
      let apiKey = inst.apiKey || "";
      if (apiKey && /^[A-Z_]+$/.test(apiKey) && process.env[apiKey]) {
        apiKey = process.env[apiKey];
      }
      result[key] = {
        label: inst.label || key,
        baseUrl: (inst.baseUrl || "").replace(/\/$/, ""),
        apiKey,
        defaultProject: inst.defaultProject || "",
      };
    }
    return { instances: result, defaultKey: raw.default || "" };
  }

  const baseUrl = (process.env.BACKLOG_BASE_URL || "").replace(/\/$/, "");
  const apiKey = process.env.BACKLOG_API_KEY || "";
  if (baseUrl && apiKey) {
    return {
      instances: {
        default: {
          label: "Default",
          baseUrl,
          apiKey,
          defaultProject: process.env.BACKLOG_PROJECT_KEY || "",
        },
      },
      defaultKey: "default",
    };
  }
  return { instances: {}, defaultKey: "" };
}

const { instances: INSTANCES, defaultKey: DEFAULT_KEY } = loadInstances();
const INSTANCE_NAMES = Object.keys(INSTANCES);

if (INSTANCE_NAMES.length === 0) {
  process.stderr.write(
    "[backlog-mcp] ERROR: No Backlog instances configured.\n"
  );
  process.exit(1);
}
process.stderr.write(
  `[backlog-mcp] Loaded ${INSTANCE_NAMES.length} instance(s): ${INSTANCE_NAMES.join(", ")} (default: ${DEFAULT_KEY})\n`
);

// ── Helpers ─────────────────────────────────────────────────────────
function resolveInstance(name) {
  const n = name || DEFAULT_KEY;
  if (!n || !INSTANCES[n])
    throw new Error(
      `Unknown instance "${n || "(none)"}". Available: ${INSTANCE_NAMES.join(", ")}`
    );
  return INSTANCES[n];
}

async function backlogGet(inst, path, params = {}) {
  const { baseUrl, apiKey } = resolveInstance(inst);
  const resp = await axios.get(`${baseUrl}/api/v2/${path}`, {
    params: { ...params, apiKey },
  });
  return resp.data;
}

async function backlogPost(inst, path, data = {}) {
  const { baseUrl, apiKey } = resolveInstance(inst);
  const resp = await axios.post(`${baseUrl}/api/v2/${path}`, data, {
    params: { apiKey },
  });
  return resp.data;
}

async function backlogPatch(inst, path, data = {}) {
  const { baseUrl, apiKey } = resolveInstance(inst);
  const resp = await axios.patch(`${baseUrl}/api/v2/${path}`, data, {
    params: { apiKey },
  });
  return resp.data;
}

async function backlogDelete(inst, path, params = {}) {
  const { baseUrl, apiKey } = resolveInstance(inst);
  const resp = await axios.delete(`${baseUrl}/api/v2/${path}`, {
    params: { ...params, apiKey },
  });
  return resp.data;
}

async function fetchAll(inst, path, params = {}) {
  const perPage = 100;
  let offset = 0;
  const all = [];
  while (true) {
    const data = await backlogGet(inst, path, {
      ...params,
      count: perPage,
      offset,
    });
    if (!Array.isArray(data) || data.length === 0) break;
    all.push(...data);
    if (data.length < perPage) break;
    offset += data.length;
  }
  return all;
}

function makeErr(err) {
  const detail =
    err.response?.data?.message || err.response?.data || err.message;
  return { content: [{ type: "text", text: `Lỗi: ${detail}` }], isError: true };
}

const instanceDesc =
  INSTANCE_NAMES.length > 1
    ? `Backlog instance: ${INSTANCE_NAMES.join(", ")} (mặc định: ${DEFAULT_KEY})`
    : `Backlog instance (mặc định: ${DEFAULT_KEY})`;

const instanceSchema = z.string().optional().describe(instanceDesc);
const projectSchema = z.string().describe("Project key hoặc ID");

// ── Server ──────────────────────────────────────────────────────────
const server = new McpServer({ name: "backlog-mcp", version: "0.4.0" });

// ════════════════════════════════════════════════════════════════════
// INSTANCE
// ════════════════════════════════════════════════════════════════════
server.tool("list_instances", "Liệt kê các Backlog instance đã cấu hình", {}, async () => {
  const list = INSTANCE_NAMES.map((k) => ({
    name: k,
    label: INSTANCES[k].label,
    url: INSTANCES[k].baseUrl,
    defaultProject: INSTANCES[k].defaultProject || "(none)",
    isDefault: k === DEFAULT_KEY,
  }));
  return { content: [{ type: "text", text: JSON.stringify(list, null, 2) }] };
});

// ════════════════════════════════════════════════════════════════════
// ISSUES
// ════════════════════════════════════════════════════════════════════

// get_issue
server.tool(
  "get_issue",
  "Lấy thông tin chi tiết một issue (bao gồm comments, attachments nếu có)",
  { issueKey: z.string().describe("Issue key, ví dụ: FMS-123"), instance: instanceSchema },
  async ({ issueKey, instance }) => {
    try {
      const issue = await backlogGet(instance, `issues/${encodeURIComponent(issueKey)}`);
      return { content: [{ type: "text", text: JSON.stringify(issue, null, 2) }] };
    } catch (err) { return makeErr(err); }
  }
);

// search_issues — dùng Backlog search API (full-text)
server.tool(
  "search_issues",
  "Tìm kiếm issue bằng full-text search trên Backlog",
  {
    keyword: z.string().describe("Từ khóa tìm kiếm"),
    instance: instanceSchema,
    projectKey: z.string().optional().describe("Lọc theo project key"),
    statusId: z.array(z.number()).optional().describe("Lọc theo status ID"),
    issueTypeId: z.array(z.number()).optional().describe("Lọc theo issue type ID"),
    priorityId: z.array(z.number()).optional().describe("Lọc theo priority ID"),
    assigneeId: z.array(z.number()).optional().describe("Lọc theo assignee user ID"),
    createdSince: z.string().optional().describe("Tạo từ ngày (yyyy-MM-dd)"),
    createdUntil: z.string().optional().describe("Tạo đến ngày (yyyy-MM-dd)"),
    limit: z.number().optional().default(30).describe("Số lượng tối đa"),
  },
  async ({ keyword, instance, projectKey, statusId, issueTypeId, priorityId, assigneeId, createdSince, createdUntil, limit }) => {
    try {
      const params = { keyword };
      if (projectKey) {
        const proj = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}`);
        params["projectId[]"] = proj.id;
      }
      if (statusId) params["statusId[]"] = statusId;
      if (issueTypeId) params["issueTypeId[]"] = issueTypeId;
      if (priorityId) params["priorityId[]"] = priorityId;
      if (assigneeId) params["assigneeId[]"] = assigneeId;
      if (createdSince) params.createdSince = createdSince;
      if (createdUntil) params.createdUntil = createdUntil;

      const issues = await fetchAll(instance, "issues", params);
      const sliced = issues.slice(0, limit);
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            total: issues.length,
            showing: sliced.length,
            issues: sliced.map((i) => ({
              key: i.issueKey,
              summary: i.summary,
              status: i.status?.name,
              priority: i.priority?.name,
              assignee: i.assignee?.name || "Unassigned",
              issueType: i.issueType?.name,
              created: i.created,
              updated: i.updated,
            })),
          }, null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// list_issues
server.tool(
  "list_issues",
  "Liệt kê issues trong project, có thể lọc theo status, type, assignee, keyword",
  {
    projectKey: projectSchema,
    instance: instanceSchema,
    statusId: z.array(z.number()).optional(),
    issueTypeId: z.array(z.number()).optional(),
    assigneeId: z.array(z.number()).optional(),
    keyword: z.string().optional(),
    limit: z.number().optional().default(50),
  },
  async ({ projectKey, instance, statusId, issueTypeId, assigneeId, keyword, limit }) => {
    try {
      const proj = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}`);
      const params = { "projectId[]": proj.id };
      if (statusId) params["statusId[]"] = statusId;
      if (issueTypeId) params["issueTypeId[]"] = issueTypeId;
      if (assigneeId) params["assigneeId[]"] = assigneeId;
      if (keyword) params.keyword = keyword;

      const issues = await fetchAll(instance, "issues", params);
      const sliced = issues.slice(0, limit);
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            total: issues.length,
            showing: sliced.length,
            issues: sliced.map((i) => ({
              key: i.issueKey,
              summary: i.summary,
              status: i.status?.name,
              priority: i.priority?.name,
              assignee: i.assignee?.name || "Unassigned",
              issueType: i.issueType?.name,
              created: i.created,
              updated: i.updated,
            })),
          }, null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// update_issue
server.tool(
  "update_issue",
  "Cập nhật issue: summary, description, status, priority, assignee, dueDate, milestone...",
  {
    issueKey: z.string().describe("Issue key, ví dụ: FMS-123"),
    instance: instanceSchema,
    summary: z.string().optional().describe("Tiêu đề mới"),
    description: z.string().optional().describe("Mô tả mới"),
    statusId: z.number().optional().describe("Status ID mới"),
    priorityId: z.number().optional().describe("Priority ID mới"),
    assigneeId: z.number().optional().describe("Assignee user ID (0 = unassign)"),
    dueDate: z.string().optional().describe("Ngày hạn (yyyy-MM-dd)"),
    milestoneId: z.array(z.number()).optional().describe("Milestone ID (mảng)"),
    parentIssueId: z.number().optional().describe("Parent issue ID"),
  },
  async ({ issueKey, instance, ...fields }) => {
    try {
      const body = {};
      for (const [k, v] of Object.entries(fields)) {
        if (v !== undefined) body[k] = v;
      }
      const issue = await backlogPatch(instance, `issues/${encodeURIComponent(issueKey)}`, body);
      return {
        content: [{ type: "text", text: `Đã cập nhật ${issueKey}:\n${JSON.stringify(issue, null, 2)}` }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// get_comments
server.tool(
  "get_comments",
  "Lấy danh sách comment của một issue",
  { issueKey: z.string().describe("Issue key"), instance: instanceSchema },
  async ({ issueKey, instance }) => {
    try {
      const comments = await backlogGet(instance, `issues/${encodeURIComponent(issueKey)}/comments`);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(
            comments.map((c) => ({
              id: c.id,
              content: c.content,
              createdUser: c.createdUser?.name,
              created: c.created,
              updated: c.updated,
            })),
            null, 2
          ),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// add_comment
server.tool(
  "add_comment",
  "Thêm comment vào một issue",
  {
    issueKey: z.string().describe("Issue key"),
    content: z.string().describe("Nội dung comment"),
    instance: instanceSchema,
  },
  async ({ issueKey, content, instance }) => {
    try {
      const comment = await backlogPost(instance, `issues/${encodeURIComponent(issueKey)}/comments`, { content });
      return {
        content: [{ type: "text", text: `Đã thêm comment vào ${issueKey} (id=${comment.id})` }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// list_my_issues
server.tool(
  "list_my_issues",
  "Liệt kê các issue được gán cho người dùng hiện tại (myself)",
  { instance: instanceSchema, statusId: z.array(z.number()).optional(), limit: z.number().optional().default(50) },
  async ({ instance, statusId, limit }) => {
    try {
      const me = await backlogGet(instance, "users/myself");
      const params = { "assigneeId[]": [me.id] };
      if (statusId) params["statusId[]"] = statusId;
      const issues = await fetchAll(instance, "issues", params);
      const sliced = issues.slice(0, limit);
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            user: me.name,
            total: issues.length,
            showing: sliced.length,
            issues: sliced.map((i) => ({
              key: i.issueKey,
              summary: i.summary,
              status: i.status?.name,
              priority: i.priority?.name,
              dueDate: i.dueDate,
              updated: i.updated,
            })),
          }, null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// ════════════════════════════════════════════════════════════════════
// PROJECTS
// ════════════════════════════════════════════════════════════════════

server.tool("list_projects", "Liệt kê tất cả project", { instance: instanceSchema }, async ({ instance }) => {
  try {
    const projects = await backlogGet(instance, "projects");
    return {
      content: [{
        type: "text",
        text: JSON.stringify(projects.map((p) => ({
          id: p.id, key: p.projectKey, name: p.name, archived: p.archived,
        })), null, 2),
      }],
    };
  } catch (err) { return makeErr(err); }
});

server.tool(
  "get_project_info",
  "Lấy thông tin chi tiết project",
  { projectKey: projectSchema, instance: instanceSchema },
  async ({ projectKey, instance }) => {
    try {
      const project = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}`);
      return { content: [{ type: "text", text: JSON.stringify(project, null, 2) }] };
    } catch (err) { return makeErr(err); }
  }
);

// ════════════════════════════════════════════════════════════════════
// METADATA (statuses, priorities, issue types)
// ════════════════════════════════════════════════════════════════════

server.tool(
  "get_statuses",
  "Lấy danh sách status của project",
  { projectKey: projectSchema, instance: instanceSchema },
  async ({ projectKey, instance }) => {
    try {
      const statuses = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}/statuses`);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(statuses.map((s) => ({ id: s.id, name: s.name })), null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

server.tool(
  "get_priorities",
  "Lấy danh sách priority (toàn space)",
  { instance: instanceSchema },
  async ({ instance }) => {
    try {
      const priorities = await backlogGet(instance, "priorities");
      return {
        content: [{
          type: "text",
          text: JSON.stringify(priorities.map((p) => ({ id: p.id, name: p.name })), null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

server.tool(
  "get_issue_types",
  "Lấy danh sách issue type của project",
  { projectKey: projectSchema, instance: instanceSchema },
  async ({ projectKey, instance }) => {
    try {
      const types = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}/issueTypes`);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(types.map((t) => ({ id: t.id, name: t.name, color: t.color })), null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// ════════════════════════════════════════════════════════════════════
// USERS
// ════════════════════════════════════════════════════════════════════

server.tool("get_myself", "Lấy thông tin người dùng hiện tại (API key owner)", { instance: instanceSchema }, async ({ instance }) => {
  try {
    const user = await backlogGet(instance, "users/myself");
    return { content: [{ type: "text", text: JSON.stringify(user, null, 2) }] };
  } catch (err) { return makeErr(err); }
});

server.tool("list_users", "Liệt kê users của project", { projectKey: projectSchema, instance: instanceSchema }, async ({ projectKey, instance }) => {
  try {
    const users = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}/users`);
    return {
      content: [{
        type: "text",
        text: JSON.stringify(users.map((u) => ({ id: u.id, userId: u.userId, name: u.name, roleType: u.roleType?.name })), null, 2),
      }],
    };
  } catch (err) { return makeErr(err); }
});

server.tool("get_user", "Lấy thông tin một user theo ID", { userId: z.number().describe("User ID"), instance: instanceSchema }, async ({ userId, instance }) => {
  try {
    const user = await backlogGet(instance, `users/${userId}`);
    return { content: [{ type: "text", text: JSON.stringify(user, null, 2) }] };
  } catch (err) { return makeErr(err); }
});

// ════════════════════════════════════════════════════════════════════
// MILESTONES (versions)
// ════════════════════════════════════════════════════════════════════

server.tool(
  "list_milestones",
  "Liệt kê milestones (versions) của project",
  { projectKey: projectSchema, instance: instanceSchema },
  async ({ projectKey, instance }) => {
    try {
      const milestones = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}/versions`);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(milestones.map((m) => ({
            id: m.id, name: m.name, description: m.description,
            startDate: m.startDate, releaseDueDate: m.releaseDueDate, archived: m.archived,
          })), null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

server.tool(
  "get_milestone_issues",
  "Lấy danh sách issue thuộc một milestone",
  {
    projectKey: projectSchema,
    milestoneId: z.number().describe("Milestone (version) ID"),
    instance: instanceSchema,
    limit: z.number().optional().default(50),
  },
  async ({ projectKey, milestoneId, instance, limit }) => {
    try {
      const proj = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}`);
      const issues = await fetchAll(instance, "issues", {
        "projectId[]": proj.id,
        "milestoneId[]": [milestoneId],
      });
      const sliced = issues.slice(0, limit);
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            total: issues.length,
            showing: sliced.length,
            issues: sliced.map((i) => ({
              key: i.issueKey, summary: i.summary,
              status: i.status?.name, assignee: i.assignee?.name || "Unassigned",
            })),
          }, null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// ════════════════════════════════════════════════════════════════════
// WIKI
// ════════════════════════════════════════════════════════════════════

server.tool(
  "list_wikis",
  "Liệt kê các trang wiki trong project",
  { projectKey: projectSchema, instance: instanceSchema, keyword: z.string().optional() },
  async ({ projectKey, instance, keyword }) => {
    try {
      const proj = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}`);
      const params = { projectIdOrKey: proj.id };
      if (keyword) params.keyword = keyword;
      const pages = await backlogGet(instance, "wikis", params);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(pages.map((w) => ({
            id: w.id, name: w.name, created: w.created, updated: w.updated,
          })), null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

server.tool(
  "get_wiki",
  "Lấy nội dung một trang wiki",
  { wikiId: z.number().describe("Wiki page ID"), instance: instanceSchema },
  async ({ wikiId, instance }) => {
    try {
      const wiki = await backlogGet(instance, `wikis/${wikiId}`);
      return { content: [{ type: "text", text: JSON.stringify(wiki, null, 2) }] };
    } catch (err) { return makeErr(err); }
  }
);

server.tool(
  "add_wiki",
  "Tạo trang wiki mới trong project",
  {
    projectKey: projectSchema,
    name: z.string().describe("Tên trang wiki"),
    content: z.string().describe("Nội dung (Markdown hỗ trợ)"),
    instance: instanceSchema,
    mailNotify: z.boolean().optional().default(false),
  },
  async ({ projectKey, name, content, instance, mailNotify }) => {
    try {
      const proj = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}`);
      const wiki = await backlogPost(instance, "wikis", {
        projectIdOrKey: proj.id, name, content, mailNotify,
      });
      return {
        content: [{ type: "text", text: `Đã tạo wiki "${name}" (id=${wiki.id}):\n${JSON.stringify(wiki, null, 2)}` }],
      };
    } catch (err) { return makeErr(err); }
  }
);

server.tool(
  "update_wiki",
  "Cập nhật trang wiki",
  {
    wikiId: z.number().describe("Wiki page ID"),
    instance: instanceSchema,
    name: z.string().optional().describe("Tên mới"),
    content: z.string().optional().describe("Nội dung mới"),
    mailNotify: z.boolean().optional().default(false),
  },
  async ({ wikiId, instance, ...fields }) => {
    try {
      const body = {};
      for (const [k, v] of Object.entries(fields)) {
        if (v !== undefined) body[k] = v;
      }
      const wiki = await backlogPatch(instance, `wikis/${wikiId}`, body);
      return {
        content: [{ type: "text", text: `Đã cập nhật wiki ${wikiId}:\n${JSON.stringify(wiki, null, 2)}` }],
      };
    } catch (err) { return makeErr(err); }
  }
);

// ════════════════════════════════════════════════════════════════════
// ACTIVITIES
// ════════════════════════════════════════════════════════════════════

server.tool(
  "get_space_activities",
  "Lấy hoạt động gần đây trong toàn space (nhật ký thay đổi)",
  {
    instance: instanceSchema,
    activityTypeId: z.array(z.number()).optional().describe("Lọc theo activity type ID"),
    minId: z.number().optional().describe("ID nhỏ nhất (phân trang)"),
    maxId: z.number().optional().describe("ID lớn nhất (phân trang)"),
    count: z.number().optional().default(30).describe("Số lượng"),
  },
  async ({ instance, activityTypeId, minId, maxId, count }) => {
    try {
      const params = { count };
      if (activityTypeId) params["activityTypeId[]"] = activityTypeId;
      if (minId) params.minId = minId;
      if (maxId) params.maxId = maxId;
      const activities = await backlogGet(instance, "space/activities", params);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(activities.map((a) => ({
            id: a.id,
            type: a.type,
            content: summarizeActivity(a),
            project: a.project?.name,
            createdUser: a.createdUser?.name,
            created: a.created,
          })), null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

server.tool(
  "get_project_activities",
  "Lấy hoạt động gần đây trong một project",
  {
    projectKey: projectSchema,
    instance: instanceSchema,
    activityTypeId: z.array(z.number()).optional(),
    minId: z.number().optional(),
    maxId: z.number().optional(),
    count: z.number().optional().default(30),
  },
  async ({ projectKey, instance, activityTypeId, minId, maxId, count }) => {
    try {
      const params = { count };
      if (activityTypeId) params["activityTypeId[]"] = activityTypeId;
      if (minId) params.minId = minId;
      if (maxId) params.maxId = maxId;
      const activities = await backlogGet(instance, `projects/${encodeURIComponent(projectKey)}/activities`, params);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(activities.map((a) => ({
            id: a.id,
            type: a.type,
            content: summarizeActivity(a),
            createdUser: a.createdUser?.name,
            created: a.created,
          })), null, 2),
        }],
      };
    } catch (err) { return makeErr(err); }
  }
);

function summarizeActivity(a) {
  const c = a.content;
  if (!c) return a.type;
  if (c.summary) return `${a.type}: ${c.summary}`;
  if (c.comment?.content) return `Comment: ${c.comment.content.slice(0, 80)}`;
  if (c.changes) return c.changes.map((ch) => `${ch.field}: ${ch.oldValue} → ${ch.newValue}`).join(", ");
  return a.type;
}

// ── Start ───────────────────────────────────────────────────────────
const transport = new StdioServerTransport();
await server.connect(transport);
process.stderr.write("[backlog-mcp] Server started on stdio\n");
