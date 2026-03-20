# backlog-mcp

MCP server cho Backlog API — hỗ trợ nhiều Backlog instances, tích hợp với GitHub Copilot, Claude Desktop và các MCP client khác.

## Tools (24)

### Instance
| Tool | Mô tả |
|------|--------|
| `list_instances` | Liệt kê các Backlog instance đã cấu hình |

### Issues
| Tool | Mô tả |
|------|--------|
| `get_issue` | Lấy thông tin chi tiết issue |
| `search_issues` | Tìm kiếm full-text issues (keyword, filter status/priority/assignee/date) |
| `list_issues` | Liệt kê issues trong project |
| `update_issue` | Cập nhật issue (summary, status, assignee, priority, dueDate...) |
| `get_comments` | Lấy danh sách comment của issue |
| `add_comment` | Thêm comment vào issue |
| `list_my_issues` | Liệt kê issue được gán cho mình |

### Projects
| Tool | Mô tả |
|------|--------|
| `list_projects` | Liệt kê tất cả project |
| `get_project_info` | Lấy thông tin chi tiết project |

### Metadata
| Tool | Mô tả |
|------|--------|
| `get_statuses` | Lấy danh sách status của project |
| `get_priorities` | Lấy danh sách priority (toàn space) |
| `get_issue_types` | Lấy danh sách issue type của project |

### Users
| Tool | Mô tả |
|------|--------|
| `get_myself` | Lấy thông tin người dùng hiện tại |
| `list_users` | Liệt kê users của project |
| `get_user` | Lấy thông tin một user theo ID |

### Milestones
| Tool | Mô tả |
|------|--------|
| `list_milestones` | Liệt kê milestones (versions) của project |
| `get_milestone_issues` | Lấy issues thuộc một milestone |

### Wiki
| Tool | Mô tả |
|------|--------|
| `list_wikis` | Liệt kê trang wiki trong project |
| `get_wiki` | Lấy nội dung trang wiki |
| `add_wiki` | Tạo trang wiki mới |
| `update_wiki` | Cập nhật trang wiki |

### Activities
| Tool | Mô tả |
|------|--------|
| `get_space_activities` | Nhật ký hoạt động toàn space |
| `get_project_activities` | Nhật ký hoạt động của project |

Mọi tool (trừ `list_instances`) đều có tham số **`instance`** (tùy chọn) để chọn Backlog nào.

## Setup

### 1. Cài đặt

```bash
npm install
```

### 2. Cấu hình instances

Chỉnh sửa `backlog-instances.json`:

```json
{
  "default": "company-a",
  "instances": {
    "company-a": {
      "label": "Công ty A",
      "baseUrl": "https://company-a.backlog.com",
      "apiKey": "BACKLOG_A_API_KEY",
      "defaultProject": "FMS"
    },
    "company-b": {
      "label": "Công ty B",
      "baseUrl": "https://company-b.backlogtool.com",
      "apiKey": "BACKLOG_B_API_KEY",
      "defaultProject": "PRJ"
    }
  }
}
```

`apiKey` có thể là:
- **Tên biến môi trường** (UPPER_CASE) — đọc từ `.env`
- **Literal string** — ghi trực tiếp

### 3. Đặt API keys vào `.env`

```bash
BACKLOG_A_API_KEY=abc123...
BACKLOG_B_API_KEY=xyz789...
```

### Fallback: chỉ dùng env vars (1 instance)

Nếu không có `backlog-instances.json`:

```bash
BACKLOG_BASE_URL=https://yourspace.backlog.com BACKLOG_API_KEY=xxx node src/mcp-server.js
```

## Tích hợp với Copilot

### Cách 1: `.vscode/mcp.json` (Recommended)

File đã có sẵn. VS Code sẽ hỏi nhập API keys lần đầu.

### Cách 2: VS Code `settings.json`

```json
{
  "mcpServers": {
    "backlog": {
      "command": "node",
      "args": ["/absolute/path/to/backlog-mcp/src/mcp-server.js"],
      "env": {
        "BACKLOG_A_API_KEY": "your-key",
        "BACKLOG_B_API_KEY": "your-key"
      }
    }
  }
}
```

### Cách 3: Claude Code CLI

```bash
claude mcp add backlog -- node /absolute/path/to/backlog-mcp/src/mcp-server.js
```

## Test

```bash
npx @modelcontextprotocol/inspector node src/mcp-server.js
```

## Ví dụ hỏi trong Copilot Chat

```
Liệt kê các Backlog instances
Tìm issue có chữ "login" trên company-a
Hiển thị thông tin issue FMS-123
Cập nhật issue FMS-456: assign cho user ID 10, status = Done
Liệt kê comment của issue PRJ-789
Issue nào được assign cho tôi trên company-b?
Danh sách status của project FMS
Liệt kê milestones của project PRJ
Tạo wiki "Hướng dẫn deploy" trong project FMS
Xem hoạt động gần đây của project FMS
```

## Cấu trúc

```
backlog-mcp/
├── .vscode/
│   └── mcp.json                # Cấu hình MCP cho VS Code
├── src/
│   ├── mcp-server.js           # MCP server (24 tools)
│   ├── ui-server.js            # Configuration UI server
│   ├── routes/
│   │   └── instances.js        # Instance CRUD routes
│   └── views/
│       ├── index.ejs           # Dashboard
│       └── instance-form.ejs   # Add/Edit form
├── backlog-instances.json      # Cấu hình nhiều Backlog instances
├── .env.example
├── .env
├── package.json
└── README.md
```

## Configuration UI

Giao diện quản lý cấu hình MCP, cho phép thêm/sửa/xóa Backlog instances qua web UI.

### Chạy UI

```bash
npm run ui        # hoặc: node src/ui-server.js
```

Mở trình duyệt tại **http://localhost:3456**

### Tính năng

- **Dashboard**: Hiển thị tất cả instances, trạng thái default
- **Thêm instance**: Form nhập label, base URL, API key, default project
- **Sửa instance**: Cập nhật thông tin đã có
- **Xóa instance**: Xóa khỏi cấu hình
- **Set Default**: Chọn instance mặc định
- **Test Connection**: Kiểm tra kết nối tới Backlog API
- **Store API Key in .env**: Tùy chọn lưu API key vào file `.env` thay vì JSON

### Thay đổi port

```bash
UI_PORT=8080 npm run ui
```
