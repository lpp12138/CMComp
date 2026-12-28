# MCP 連線指南

透過 MCP，外部助手可以查詢目前工作區的收藏、品書和購買進度。如果只使用內建的品書助手，可以跳過本頁。

## 1. 在存有收藏的視窗開啟連線

請使用本機完整版。若要從原始碼執行，請先安裝 Node.js 24 或更新版本，啟動後開啟 `http://127.0.0.1:4317`。外部用戶端需要在同一臺電腦上透過 stdio 啟動指令碼。只接受遠端 URL 的用戶端無法直接連線，公開網頁版也不提供本機服務。

1. 瀏覽器和 Mac 用戶端各自儲存收藏。請在存有清單的視窗中選擇工作區，開啟 **本地設定 → 服務連線 → MCP 工具連線**。
2. 勾選 **開啟本機 MCP 連線**，先維持唯讀模式。若希望下次開啟時沿用這份設定，可在自己的電腦上勾選 **在這臺裝置記住 MCP 連線金鑰**。點選 **儲存設定**。
3. 看到 **MCP 已連線** 後點選 **本機 MCP 自檢**，核對屆次、工作區和權限。請保持視窗開啟，切換工作區會改變後續查詢的範圍。

## 2. 設定外部用戶端

| 用戶端 | CMComp 按鈕 | 設定檔位置 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp) | 複製 Codex 配置 | 在 `~/.codex/config.toml` 新增或更新 `[mcp_servers.cmcomp]` 及其對應的 `env` 區段。 |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | 複製 Gemini CLI 設定 | 合併到 `~/.gemini/settings.json`，重新啟動後用 `/mcp` 檢視工具。 |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | 複製 JSON | 開啟 Settings → Developer → Edit Config，編輯 `claude_desktop_config.json`。 |
| Cursor | 複製 JSON | 合併到個人設定 `~/.cursor/mcp.json`。 |

已有 `mcpServers` 時，只新增或替換其中的 `cmcomp`，保留其他服務。儲存設定並重新啟動用戶端後，指令碼會自動執行。設定含有連線金鑰，請勿將設定貼到對話中或提交至版本庫。連線本身無需模型 API 金鑰。

## 3. 從用戶端驗證

自檢只驗證本機服務。請在外部助手中依序傳送以下兩則訊息，先核對工作區，再對照清單檢查結果。

> 呼叫 CMComp 的 `get_context`，報告目前工作區、屆次、日期和寫入權限。

> 只查本機資料。用 `list_saved_menus` 列出第 2 天已加星號且有品書的攤位，最多 5 個。若沒有符合條件的攤位，請回傳空清單。

查詢和推薦功能在唯讀模式下即可使用。需要修改清單時，勾選 **允許 MCP 寫入當前清單** 並儲存。合併地圖一律為唯讀。外部助手能看到工具回傳的備註等內容，連網查詢可能產生費用。

## 4. 排查連線問題

- **沒有複製按鈕** — 儲存後等待連線。每組金鑰一次只能連接一個視窗。若金鑰已在使用中，請關閉舊視窗或產生新的金鑰。
- **自檢通過但用戶端查不到** — 確認用戶端已重新載入設定，並確認 `CMCOMP_URL` 指向本機網頁服務。預設連接埠是 4317，4318 只提供隊伍 API。
- **重開後失效** — 關閉分頁後，暫存的金鑰就會失效。更換金鑰或移動程式後，重新複製設定並重新啟動用戶端。
- **找不到 Node** — 把 `command` 換成本機 Node 的絕對路徑，並檢查 `args` 中的指令碼路徑。

## 設定範例

建議直接使用按鈕複製設定。若要手動設定，請將範例中的指令碼絕對路徑、服務網址和金鑰換成實際值。下方依次為 Codex TOML 和通用 JSON。Gemini CLI 的專用設定在 `cmcomp` 內另有 `"timeout": 320000`（毫秒），對應 Codex 的 320 秒。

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

[CMComp 使用指南](Home.md) · [品書助手](Assistant.md)
