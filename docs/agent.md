# 品书助手和外部 MCP

## 查看摊位卡片

点击右下角可拖动的「品书助手」浮钮，直接提问或使用快捷消息。助手按本轮提问的语言回答，保留社团名、作品名和摊位号原文。「星标品书」和「待购摊位」可离线查看。没有配置模型时，「偏好推荐」使用本地偏好和星标匹配。

在个人库连接已登录的 Circle.ms 后，可以问「在 Circle 搜索第二天的蔚蓝档案社团」。助手按屏搜索官网，未缓存的社团也能找到。点击卡片查看详情或定位到地图，点「在官网目录继续浏览」保留关键词和日期。卡片显示缩略图不会将图片发给模型。

「偏好推荐」默认只将星标社团名作为偏好样本，助手可用名称搜索相关资料。打开「本地设置 → 模型接口 → 允许助手读取星标社团头图」后，分析时会自动发送最多 12 个社团的头图样本，无需逐张确认。读不到图片时使用名称。关闭权限对后续请求生效。

在「本地设置 → 模型接口」填写服务商给出的 Chat Completions 接口地址和 API Key，点「获取模型列表」。按模型名称或 ID 筛选，选中后测试并保存。订阅中转地址需保留平台提供的路径前缀。列表来自当前平台，不保证每个模型都能调用工具。没有列表时可手动填写模型 ID。静态版需要服务商允许跨域。

推荐新社团时，助手优先用 `web_search` 发送公开关键词，每次最多返回 6 条来源，再通过当届官网目录核对。只有匹配到目录记录的推荐才会显示社团卡片。Google 搜索结果和建议会单独显示，不传回模型，目录查询独立进行。

自动识别 Grok、OpenAI、Claude、Gemini、GLM、Qwen、Kimi、OpenRouter、Perplexity、Ollama Cloud 和 DeepSeek 的已适配接口。具体支持情况和额外费用取决于模型和套餐。第三方中转若支持 Responses 搜索，请在「联网搜索协议」选择 OpenAI 或 Grok。请求仍发往填写的接口地址。选择「关闭」可仅使用目录和本地清单。

每次提问最多执行 6 次工具调用，分至多 3 轮，之后只生成答案。公开网页搜索每轮最多 1 次，两轮之间的网页搜索至少间隔 2 秒。官网目录请求最多 2 次，间隔至少 1.2 秒，同轮相同关键词和日期复用搜索结果。手动浏览目录不受此限制。对话只显示最终回答和一组摊位卡片，文字上限 900 个字符，卡片最多 6 张，快捷偏好推荐最多 3 张。

## 在网页里使用模型

打开「本地设置」，填写接口地址、模型名和密钥。模型需要兼容 Chat Completions 的 tools 和 tool_calls。读图还需要支持 image_url 的视觉模型。测试连接只验证普通对话，工具调用可用「找出我星标中有品书的社团」验证。

网页把当前可用的工具清单随问题发给模型，在浏览器执行查询后，只返回相应结果。模型不会获得本机 MCP 连接密钥或 GitHub 令牌。云端模型能看到返回的社团资料、备注及购买记录。对话仅保存在当前面板中，关闭会清空，停止生成不会撤销已经确认的修改。

- 修改记录和发送品书原图需要逐次确认。GitHub 合并地图只读。连接官网时，确认修改已关联的收藏会写入真实 Circle.ms 账号。
- 每轮最多发送共 6 MiB 的图片。某些外链图仅可展示，来源站点不允许读取像素时请改用本地上传图片。
- 静态站直接从浏览器调用接口，需要模型服务允许站点跨域请求。本机完整版会在转发服务可用时使用该服务。离线推理需要可访问的本地模型。网页助手无需外部 MCP。
- 安装 Chrome 扩展并在 CMComp 页点击图标后，网页可直接连接 X 和 Circle.ms。没有扩展时静态站仍可查询本地资料并读取 Bluesky 公开帖子。

## 外部 MCP 客户端

MCP 默认关闭。开启后，工具使用当前连接窗口里的个人库、队伍或 GitHub 合并地图。切换工作区会改变后续查询的范围。浏览器和 Mac 客户端各有独立的本机收藏，请在你实际使用的窗口开启连接。

## 首次连接

1. 在本机安装 Node.js 24 或更新版本，启动 CMComp，打开[本机页面](http://127.0.0.1:4317/)，选择要使用的工作区。
2. 在本机设置里开启 MCP，复制配置，并保持当前页面打开。每个密钥同时连接一个窗口。
3. 按客户端选用下面一种配置。将示例路径换成实际脚本的绝对路径，密钥填入本机设置生成的值。移动程序目录或更换密钥后，重新复制配置并重载 MCP 客户端。
4. 先让助手「在 CMComp 查第 1 天前 5 个星标摊位，告诉我当前工作区名和匹配总数」。核对结果后，如需修改记录，再单独开启写入权限。

客户端会在后台运行 `node agent/mcp.mjs`，通过[标准输入输出](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio)收发消息。手动运行时等待输入属于正常现象，无需另开一个常驻 MCP 进程。若桌面程序找不到 `node`，可将 `command` 改为本机设置中显示的 Node 可执行文件绝对路径。

| 环境变量 | 设置 |
| --- | --- |
| `CMCOMP_URL` | 当前电脑网页服务地址，默认为 `http://127.0.0.1:4317`。独立队伍 API 的 4318 端口不提供此功能。 |
| `CMCOMP_BRIDGE_KEY` | CMComp 当前窗口的 MCP 连接密钥。保留在个人配置中，勿随项目提交或发给队友。 |

## Codex

在 `~/.codex/config.toml` 添加以下内容。已有同名配置时直接更新该段。详见 [Codex MCP 配置](https://developers.openai.com/codex/mcp)。

```toml
[mcp_servers.cmcomp]
command = "node"
args = ["/absolute/path/CMComp/agent/mcp.mjs"]
tool_timeout_sec = 320

[mcp_servers.cmcomp.env]
CMCOMP_URL = "http://127.0.0.1:4317"
CMCOMP_BRIDGE_KEY = "替换为本机连接密钥"
```

## 使用 JSON 的客户端

以下示例适用于采用 [mcpServers 配置](https://modelcontextprotocol.io/docs/develop/connect-local-servers)的客户端。如果已有其他服务，只需合并 `cmcomp` 这一项。Windows 路径可写成 `C:/Apps/CMComp/agent/mcp.mjs`。

```json
{
  "mcpServers": {
    "cmcomp": {
      "command": "node",
      "args": ["/absolute/path/CMComp/agent/mcp.mjs"],
      "env": {
        "CMCOMP_URL": "http://127.0.0.1:4317",
        "CMCOMP_BRIDGE_KEY": "替换为本机连接密钥"
      }
    }
  }
}
```

## 查询、预览与写入

- 用 `search_circles` 搜索，或用 `recommend_circles` 按偏好筛选。每次默认返回 30 条，最多 100 条。`offset` 表示跳过的结果数，第一批设为 0。获取摊位 ID 后，用 `get_circle` 查看详情，`locate_circle` 在地图定位，`list_items` 查看购买清单。
- 配置 Grok 并启用 X 搜索后，品书库和 `scan_menus` 可直接通过 X Search 查找公开原帖。每批最多五个账号，搜索可能额外计费。仅在核对原帖作者、届次、品书关键词和单张原图后自动补齐。没有账号时，在品书库的「X 搜索范围」选择社团名预览并手动确认。
- 取消勾选「使用 Grok 搜索 X」后，网页采集复用 CMComp 的专用浏览器。首次使用在本地设置中点「连接 X 网页」。收到 `x-login` 时重新连接后重试，`x-unavailable` 表示该账号不可用。网页采集只读，品书写入仍由工作区权限和 apply 控制。
- 外部 Agent 通过 `search_circles` 的 `marked=true` 筛选星标，核对工作区和届次。用 `update_menu` 传入 id、menuUrl 和可选的 imageUrl，或仅传 id 和 socialUrl 补充社交主页。用 `get_circle` 回读确认，原有上传图片会保留。
- `scan_menus` 默认只预览。可传入一组 `ids` 缩小范围。支持 MCP 提示词的客户端还可调用 `find_menus` 和 `filter_preferences`，两者均接受可选的 `query`。
- 开启写入后，可用 `set_progress` 修改整摊进度（`pending` 未购买、`queued` 在排、`bought` 已购买、`other` 其他且需传 `progressNote`），用 `set_mark` 更改星标、`edit_favorite` 修改个人库内的 Circle 颜色与备注、`add_items` 一次新增多种物品、`update_menu` 更新品书，也可给 `scan_menus` 设置 `apply=true`。在本机个人版对已关联摊位调用这两个收藏工具会更改真实 Circle.ms 账号。取消收藏范围沿用官网设置，未关联摊位及队伍星标只修改当前工作区。GitHub 和 Google 表格合并地图始终只读。
- 如果结果超过 256 KiB，请按摊位分批查询。写入后的响应过大或连接中断时，先核对已保存的记录，避免重复添加。关闭 MCP 开关或连接窗口即可断开。

## Circle.ms 网页目录

在个人版调用 `web_catalog`，例如 `{"query":"MochiPeach","apply":false}`。可用 day 限定日期。省略 query 和 day 读取当前专用窗口内的列表。首次可在「社团列表 → 官网目录 → 官网」完成登录。返回社团名、日期、摊位、网页 ID 和社团图数量。MCP 工具仅在开启写入并传入 apply=true 时写入。打开 CMComp 的官网目录时，界面会独立同步当前可见内容。之后使用 search_circles 查本地 ID，供 locate_circle 和 add_items 使用。网页 ID 与本机 ID 不通用。
