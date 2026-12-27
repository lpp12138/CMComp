# MCP 接入指南

通过 MCP，外部助手可以查询当前工作区的收藏、品书和购买进度。只用内置品书助手可以跳过本页。

## 1. 连接有收藏的窗口

使用本机完整版。源码运行需要 Node.js 24 或更新版本，启动后打开 `http://127.0.0.1:4317`。外部客户端需要在同一台电脑上通过 stdio 启动脚本。只接受远程 URL 的客户端无法直接连接，公开网页版也不提供本机服务。

1. 浏览器和 Mac 客户端各自保存收藏。在有目标清单的窗口选择工作区，打开 **本地设置 → 服务连接 → MCP 工具连接**。
2. 勾选 **开启本机 MCP 连接**，先保持只读。希望重开后继续使用同一配置，可在自己的电脑上勾选 **在这台设备记住 MCP 连接密钥**。点击 **保存设置**。
3. 看到 **MCP 已连接** 后点击 **本机 MCP 自检**，核对届次、工作区和权限。保持窗口打开，切换工作区会改变后续查询的范围。

## 2. 把配置放进客户端

| 客户端 | CMComp 按钮 | 配置位置 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp) | 复制 Codex 配置 | 在 `~/.codex/config.toml` 添加或更新 `[mcp_servers.cmcomp]` 和对应的 `env` 段。 |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | 复制 Gemini CLI 配置 | 合并到 `~/.gemini/settings.json`，重启后用 `/mcp` 查看工具。 |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | 复制 JSON | 打开 Settings → Developer → Edit Config，编辑 `claude_desktop_config.json`。 |
| Cursor | 复制 JSON | 合并到个人配置 `~/.cursor/mcp.json`。 |

已有 `mcpServers` 时，只添加或替换其中的 `cmcomp`，保留其他服务。保存并重启客户端。客户端会自动启动脚本。配置含有连接密钥，请勿贴到聊天框或提交到仓库。连接本身无需模型 API 密钥。

## 3. 从客户端验证

自检只验证本机服务。请在外部助手里依次发送以下两条消息，先核对工作区，再和清单对照。

> 调用 CMComp 的 `get_context`，报告当前工作区、届次、日期和写入权限。

> 只查本地，用 `list_saved_menus` 列出第 2 天已有品书的星标摊位，最多 5 个。没有匹配就返回空列表。

查询和推荐可以保持只读。需要修改清单时，勾选 **允许 MCP 写入当前清单** 并保存。合并地图始终只读。外部助手能看到工具返回的备注等内容，联网查找可能产生费用。

## 4. 排查连接问题

- **没有复制按钮** — 保存后等待连接。一个密钥只能连接一个窗口，若被占用，请关闭旧窗口或另生成密钥。
- **自检通过但客户端查不到** — 确认客户端已重载配置，`CMCOMP_URL` 指向本机网页服务。默认端口是 4317，4318 只提供队伍 API。
- **重开后失效** — 临时密钥只在当前标签页会话有效。换密钥或移动程序后，重新复制配置并重启客户端。
- **找不到 Node** — 把 `command` 换成本机 Node 的绝对路径，并检查 `args` 中的脚本路径。

## 配置示例

优先使用按钮生成的配置。手动填写时，替换脚本绝对路径、服务地址和密钥。下方依次为 Codex TOML 和通用 JSON。Gemini CLI 的专用配置在 `cmcomp` 内另有 `"timeout": 320000`（毫秒），对应 Codex 的 320 秒。

```toml
[mcp_servers.cmcomp]
command = "node"
args = ["/absolute/path/CMComp/agent/mcp.mjs"]
tool_timeout_sec = 320

[mcp_servers.cmcomp.env]
CMCOMP_URL = "http://127.0.0.1:4317"
CMCOMP_BRIDGE_KEY = "YOUR_CMCOMP_BRIDGE_KEY"
```

```json
{
  "mcpServers": {
    "cmcomp": {
      "command": "node",
      "args": ["/absolute/path/CMComp/agent/mcp.mjs"],
      "env": {
        "CMCOMP_URL": "http://127.0.0.1:4317",
        "CMCOMP_BRIDGE_KEY": "YOUR_CMCOMP_BRIDGE_KEY"
      }
    }
  }
}
```

[CMComp 使用指南](Home.md) · [品书助手](Assistant.md)
