# CMComp · Comic Market 逛展助手

从 X、Bluesky 找到社团的品书，让 AI 帮你读图列价，和朋友分头采购。出发前，把摊位地图和购买清单一起印出来，或带一份能搜索的交互式地图。

[**打开网页版**](https://lpp12138.github.io/CMComp/)　·　[下载安装包](https://github.com/lpp12138/CMComp/releases/latest)　·　[新手图解](docs/wiki/Getting-Started.md)　·　[Wiki](https://github.com/lpp12138/CMComp/wiki)

[简体中文](https://github.com/lpp12138/CMComp/wiki/Home) · [繁體中文](https://github.com/lpp12138/CMComp/wiki/Home-zh-Hant) · [日本語](https://github.com/lpp12138/CMComp/wiki/Home-ja) · [English](https://github.com/lpp12138/CMComp/wiki/Home-en)

| 想做什么 | 从这里开始 |
| --- | --- |
| [找品书](#找品书) | 从 Circle.ms 收藏出发，只查还缺品书的摊位 |
| [接入 AI](#接入-ai) | 用内置助手读品书、算预算，或通过 MCP 连接 Codex |
| [和朋友组队](#和朋友组队) | 发邀请链接，按人汇总需求，查看谁在排队 |
| [导出地图和清单](#导出地图和清单) | 打印 A4、保存图片、搜索交互式地图，或用 CSV 对账 |

**第一次用？** 网页版就能手动记清单、加入队伍，无需登录 Circle.ms 或配置 AI。默认活动为 **C109**，记得先选参展日。

## 找品书

社团图用来认摊，**品书**才是列出新刊、周边和价格的商品图。收藏较多时，可以只查还缺图的摊位。

1. **选摊位**　在「品书库」点「从 Circle 更新」同步收藏，也可以手动添加摊位，填上社团的 X 或 Bluesky 主页。
2. **批量找图**　点「从社交媒体寻找品书」，勾选「仅星标」和「仅缺少品书」，再点「仅预览」。打开候选原帖，核对届次、摊位号和配图。
3. **边看边记**　切到「连续浏览」，用 ← / → 换摊，按 M 标记已看。看到想买的就点「添加物品」，一次记下多款商品。下次勾选「只看未读」接着看。

<p align="center">
  <img src="docs/images/menus.png" width="520" alt="已接入模型的品书查找窗口，限定为星标且缺少品书的摊位，可先预览再补齐">
</p>

不接模型也能预览公开的 Bluesky 帖子。查 X 需要登录，静态网页版还需连接浏览器扩展。手机上同步 Circle.ms 收藏请用独立 App，iPhone 版需自行签名。[查看平台选择](docs/wiki/Getting-Started.md) · [连接账号与查找品书](docs/wiki/Catalog.md)

## 接入 AI

**内置品书助手**　在「本地设置 → 模型」填写服务商提供的接口地址和 API Key，点「获取模型列表」选择模型，或直接填写模型 ID。点「测试模型连接」，再点「保存并打开品书助手」。图中的地址和模型 ID 仅作示例。

<p align="center">
  <img src="docs/images/model.png" width="600" alt="模型接口设置，示例地址和模型 ID 仅作演示，API Key 留空">
</p>

| 可以直接问 | 需要准备 |
| --- | --- |
| 读第一张星标品书，列出商品和价格。 | 选择支持读图的模型，核对预览后确认发送图片 |
| 按社团汇总我还没买的商品，算算还要带多少日元。 | 在清单里填好单价、数量和已购数 |
| 在 Circle 搜索第二天的蔚蓝档案社团。 | 在个人版连接 Circle.ms 官网目录 |

模型还能帮你**批量核对原帖**。回到「从社交媒体寻找品书」，预览后点「补齐已核实项」。支持联网搜索的接口还可以按社团名查找，重名时请核对账号和摊位。

连接测试只验证普通对话。查询清单需要兼容 Chat Completions 且支持工具调用的接口。提问和查询结果会发给所选模型服务。[品书助手设置与示例](docs/wiki/Assistant.md)

**外部 AI 客户端**　在本机完整版打开「本地设置 → 服务连接 → MCP 工具连接」，启用连接并复制配置，保持当前窗口打开。默认只读。[接入 Codex 等 MCP 客户端](docs/agent.md)

## 和朋友组队

- **队长**　在「我的队伍 → Google 表格 → Apps Script」按[队长图解](docs/wiki/Apps-Script.md)建队，发出邀请链接。每人一个分页，总表自动汇总。
- **队员**　打开邀请链接，填队内唯一的昵称，无需 Google 账号。在「品书库」点「加入队伍列表」会分享**你在该摊的全部需求**。只想托买一件，就直接在「队伍列表」添加那一件。
- **到现场**　到队尾点「在排」，让队友知道谁在排队。只买到一部分就[逐项记录已购数量](docs/wiki/Shopping.md)，补齐后更新这些数字，再点「已购买」。[查看其他组队方式](docs/wiki/Team.md)

<p align="center">
  <img src="docs/wiki/images/gas-team.png" width="460" alt="组队服务入口，可创建或加入队伍，也可选择 Google 表格或 GitHub 加密表格">
</p>

## 导出地图和清单

打开 **「摊位地图 → 打印地图」**，把地图页和购买列表排在一起。购买表可选文字或图文，还能用文本框写上集合时间和地点。

<p align="center">
  <img src="docs/images/export.png" width="900" alt="打印地图界面，预览东 1 至 3 馆底图，右上角已选交互式 HTML 格式">
</p>

| 用途 | 选择 | 得到什么 |
| --- | --- | --- |
| 带纸质地图进场 | 打印 / A4 PDF | 当前页或整套地图和购买表 |
| 把地图发到群里 | PNG | 单页图片，多页自动打包为 ZIP |
| 在手机上查摊 | 交互式 HTML | 可缩放、可搜索摊位或物品的文件 |
| 和队友对账 | 购买列表 → 导出筛选列表 CSV | 筛选后的明细，含需求人、单价、已购数、待购数和已购金额 |

**换机或从网页转到 App** 时，请另存个人备份。各端的个人库分开保存，在「Circle.ms → 备份或迁移个人数据 → 导出个人备份」按届导出 JSON，无需登录。备份包含个人清单、备注和本地图片，不含模型密钥和队伍身份。[恢复备份与离线检查](docs/wiki/Offline.md)

---

[常见问题](docs/wiki/Troubleshooting.md) · [开发与部署](docs/maintenance.md) · [MIT 许可](LICENSE)

CMComp 是非官方项目。[场馆资料](docs/venue.md)、[企业目录](docs/corporate.md)和社团图片等内容归各自权利人所有。
