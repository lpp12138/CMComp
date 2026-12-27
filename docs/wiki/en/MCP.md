# MCP setup guide

MCP lets an external assistant check favorites, menus and purchase progress in your current workspace. Skip this guide if you only use the built-in Menu Assistant.

## 1. Connect the window with your favorites

Use the full local edition. To run from source, install Node.js 24 or later, start CMComp and open `http://127.0.0.1:4317`. Your client must be able to launch a local script over stdio on the same computer. The public website and clients that only accept remote URLs cannot connect this way.

1. The browser and Mac app keep separate favorites. Select the workspace in the window with your list. Open **Settings → Links → MCP tool connection**.
2. Select **Enable local MCP connection** and leave writes off. On your own computer, select **Remember the MCP connection key on this device** to reuse the configuration across sessions. Click **Save settings**.
3. When you see **MCP is connected**, click **Test local MCP**. Check the event, workspace and permissions. Keep the window open. Switching workspaces changes what later queries can see.

## 2. Configure your client

| Client | CMComp button | Where to paste |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp) | Copy Codex configuration | Add or update `[mcp_servers.cmcomp]` and its `env` section in `~/.codex/config.toml`. |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | Copy Gemini CLI config | Merge into `~/.gemini/settings.json`. Run `/mcp` after restarting to see the tools. |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | Copy JSON | Open Settings → Developer → Edit Config and edit `claude_desktop_config.json`. |
| Cursor | Copy JSON | Merge into your personal `~/.cursor/mcp.json`. |

If you already have `mcpServers`, add or replace only its `cmcomp` entry. Save and restart the client. It launches the script automatically. The configuration contains your connection key. Keep it out of chats and repositories. The connection itself needs no model API key.

## 3. Verify from the client

The self-test checks the local service. Send these prompts separately in your external assistant. Check the workspace first, then compare the results with your list.

> Call CMComp’s `get_context` and report the workspace, event, day and write permissions.

> Use only local data. Call `list_saved_menus` for up to five starred Day 2 booths with saved menus. Return an empty list if none match.

Queries and recommendations work in read-only mode. To edit your list, select **Allow MCP to write to the current list** and save. Merged maps stay read-only. The assistant can see notes returned by tools. Online searches may incur charges.

## 4. Troubleshooting

- **No copy buttons** — Save and wait for the connection. Each key serves one window. Close the previous window or generate a separate key.
- **Self-test passes but queries fail** — Reload the client configuration. Check that `CMCOMP_URL` points to the local web service, normally on port 4317. Port 4318 serves only the team API.
- **Connection lost after reopening** — Temporary keys last for the tab session. After rotating a key or moving the app, copy the configuration again and restart the client.
- **Node missing** — Set `command` to the absolute path of the Node executable and check the script path in `args`.

## Configuration examples

Prefer the generated configuration. For manual setup, replace the absolute script path, service address and key below. The examples show Codex TOML followed by generic JSON. Gemini CLI adds `"timeout": 320000` in milliseconds inside `cmcomp`, equivalent to 320 seconds in Codex.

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

[CMComp Guide](Home.md) · [Menu assistant](Assistant.md)
