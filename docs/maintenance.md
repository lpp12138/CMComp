# 安装与维护参考

日常使用请从[新手指南](wiki/Home.md)开始。下文的命令在项目根目录运行，适用于搭建站点和维护队伍数据的人。

## Windows 桌面版

1. 从 [Releases](https://github.com/lpp12138/CMComp/releases/latest) 下载 `CMComp-Windows-x64-Setup.exe`，适用于 Windows 10 或 11 的 x64 电脑。当前安装包未做代码签名。缺少 Microsoft Edge WebView2 时安装程序会联网补装。
2. 在开始菜单打开 CMComp。点「Circle.ms → 登录 Circle.ms」，在弹出的官网窗口登录。回到「品书库」点「从 Circle 更新」。如果只是入队购物，可以跳过登录。
3. 更新时关闭 CMComp 并运行新版安装程序。个人库和登录状态保存在当前用户的 `%LOCALAPPDATA%\CMComp\WebView2`。卸载会保留这些资料。网页版与桌面版各自保存数据，换端前先备份个人库。

桌面安装版内置界面和地图。已有资料可离线查看，新图片和官方目录需要联网。Google 表格使用 Apps Script。外部 MCP 服务、读取已登录 Chrome 的 X 页面和自用网页 OAuth 仍需使用对应的源码版或网页版。

在 Windows 上自行打包需安装 Node.js 24 或更新版本、.NET 10 SDK、PowerShell 7 和 Inno Setup。运行以下命令生成安装包。

```powershell
npm ci
npm run build:windows
dotnet publish windows/CMComp.csproj -c Release -o output/win-x64
./windows/package.ps1 -Version 1.0.0
```

## 用源码启动

在 Windows、macOS 或 Linux 安装 Node.js 24 或更新版本。解压源码，在含有 package.json 的目录打开终端，逐行执行。

```sh
npm ci
npm run build
npm start
```

打开 [CMComp 本机版](http://127.0.0.1:4317/)。个人库、Google 表格和 GitHub 队伍可独立使用。要启用自建队伍，另开终端执行 `npm run team`，默认监听 4318。

本机网页连接需要 Chrome 或 Edge，可用 CMCOMP_BROWSER 指定程序路径。登录窗口使用当前系统用户的 `~/.cmcomp/webcatalog` 和 `~/.cmcomp/x`。账号资料不随应用迁移。不要把这些目录、个人备份、队伍链接、密钥或数据库提交到仓库。

## 构建与发布

| 命令 | 用途 |
|---|---|
| `npm run dev` | 开发预览，本地 API 代理指向 4318 |
| `npm test` | 运行自动化测试。浏览器测试需要可用的 Chrome、Edge 或 Chromium |
| `npm run build` | 构建本机网站和浏览器扩展 |
| `npm run build:pages` | 构建静态站到 output/pages，默认站点路径为 /CMComp/ |
| `npm run preview:pages` | 本机预览构建好的静态站 |
| `npm run build:all` | 构建本机网站、静态站和扩展 |
| `npm run clean` | 清理构建与技能缓存，保留数据库和备份。之后请重新构建 |

静态站点使用 HTTPS。部署到其他路径时，调整 package.json 中静态构建和预览的 base。独立 App 离线检查与个人备份见[出发前准备](wiki/Offline.md)。使用自建队伍时，需要另行提供队员能访问的队伍服务。

安装桌面 Chrome 扩展时在 `chrome://extensions` 打开开发者模式，加载已解压的 `output/CMComp-X`。登录 X 或 Circle.ms 后，在 CMComp 标签页点扩展图标，确认显示 ON。扩展默认只启用本机页面。给静态站打包前，在本机未跟踪的 `.env.local` 设置 `CMCOMP_PAGES_URL=https://example.org/CMComp/`，换成实际网址再构建。GitHub Actions 可从 GITHUB_REPOSITORY 推导默认 Pages 地址。更换地址后重新加载扩展。

只有推送到 `release` 分支才会自动运行测试和构建。全部通过后，最新提交会自动发布到 [GitHub Releases](../../../releases)，版本号使用 `release-运行编号`。每次发布提供 Chrome 扩展、静态网页、macOS DMG（文件名标明芯片架构）和 Linux AMD64 Docker 镜像。失败时可在 Actions 里重跑失败的任务。

线上站点仍通过 Publish CMComp website 手动部署。发布前需在仓库配置 Pages 来源及站点可见性，不要把队伍数据放进静态文件夹。

## macOS 安装

打开 DMG，把左侧的 CMComp 沿箭头拖到右侧的「应用程序」，等复制完成后推出安装盘。更新时先退出应用，再拖入新版并选择「替换」。客户端连接本机的 4317 端口，需另行[启动本地服务](#用源码启动)。服务启动后在客户端按 ⌘R 重新加载。

## macOS 登录启动项

macOS 也可以直接运行 `npm run install:mac` 构建客户端并注册当前用户的两个登录启动项。更新时重复同一命令。启动项依赖项目路径，移动目录后重新安装。日志在 ~/Library/Logs/CMComp-web.log 和 CMComp-team.log。切换外部 TEAM_SERVER 后，安装脚本会取消同一目录注册的本地队伍服务，保留数据。卸载启动项可执行以下命令。

```sh
for service in local.cmcomp.web local.cmcomp.team; do
  launchctl bootout "gui/$(id -u)/$service"
  rm -f "$HOME/Library/LaunchAgents/$service.plist"
done
```


## Google 表格

首次部署请看[队长图文教程](wiki/Apps-Script.md)。成员加入和日常操作见[组队指南](wiki/Team.md)。

队长升级已部署的副本时，先备份原表与脚本。使用项目中的 `google-apps-script/Code.gs` 更新原绑定项目，在「部署 → 管理部署」编辑原部署，选择新版本并部署。刷新表格后用「CMComp → 刷新总表」更新汇总和进度。不要把队伍数据填入公开模板。

**直接在个人分页修改**　有原表编辑权限时，打开「CMComp → 设置我的修改署名」，填写自己的队内昵称。它仅用于这个脚本，不需要把账号邮箱放进表格。未设置时用 Google 提供的临时用户编号，身份不可用时标明匿名。昵称由用户自行填写，不代表已验证的真实身份。

修改 H 列进度（未购买、在排、已购买、其他）或该行的 R 列进度备注时，表内脚本会将 UTC 时间写入 S 列、署名写入 Z 列。只改数量或单价不会改变进度。等待脚本完成后，总表和应用按最新进度合并。应用的旧进度写入遇到冲突时会先拉取新版本。脚本不追溯历史编辑，也不会收到其他程序用 API 写入的编辑事件。旧版队长更新脚本并发布新版本后，在菜单中刷新总表并重连。

模板首页提供简中、繁中、日语和英语说明。CMComp 菜单跟随各自的 Google 账号语言，表头采用队长首次初始化时的语言。个人页 H 列下拉选项和总表进度使用与表头相同的语言。应用会识别四语进度并按各自界面语言显示。脚本升级后可用「刷新总表」转换旧进度，保留原修改人和时间。多账号同时登录时，如脚本编辑器无法打开，请在仅登录队长账号的浏览器窗口中打开副本。

**站点模板配置**　服务端和 Docker 使用环境变量 `GOOGLE_TEMPLATE_URL`。本地构建或静态站点可在未跟踪的 `.env.local` 中设置 `VITE_GOOGLE_TEMPLATE_URL`，GitHub Actions 则读取同名用途的仓库变量 `GOOGLE_TEMPLATE_URL`。只配置空白模板的公开 Google 表格链接，应用自动生成 /copy 地址。不要填写队伍数据表、部署链接或密钥。模板副本独立运行，模板代码更新不会覆盖已复制的项目。

邀请链接包含共享密钥。持有者可以读取队伍数据并使用任意昵称写入个人分页，修改人按昵称记录。只分享给可信成员。需要停用旧链接时，在 Apps Script 的「管理部署」中归档旧部署。网页通过脚本以部署者身份访问固定表格，直接打开原表仍需要相应的 Google 权限。

### 自用 OAuth · Sheets API

选择「我的队伍 → Google 表格 → 自用 OAuth」，粘贴共享表格链接，填写队内唯一的昵称作为分页 ID。重连时使用原来的 ID 即可复用个人分页。

1. 点「添加」，用有编辑权限的 Google 账号授权。应用会只读检查本届的分页、表头和总表公式。格式正确且已有个人分页时会直接连接。若当前浏览器尚未配置自用 OAuth，这一步只能检查链接格式。
2. 根据提示确认需要的操作。新表或格式不匹配时，点「初始化表格」创建缺少的分页或修复表头和汇总公式，保留已有购买记录。如果只缺你的分页，点「创建个人分页」，应用也会更新总表公式。若已在 Google 表格中手动修正，点「重新检查」即可。
3. 原生宏可选。若勾选了安装宏，初始化时会一并尝试安装。已配置好表格但尚未安装宏时，点「安装原生宏」确认。仅用公式也能自动汇总。

如果只想在网页上编辑，可点「在 Google 表格中打开」。链接允许匿名编辑时可直接在 Google 网页修改，应用内通过 [Sheets API 写入](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/update)仍需授权。表格里的 ID 是分工约定，所有编辑者都能改动所有分页。表格明文共享，勿发布私人备注。

- 「选择并发布我的表格」将选中摊位和购买项写入自己的 `CM·ID` 分页。重新发布会以本机所选内容替换同一摊位的原记录。队友在表格内直接编辑后，点「拉取全队表格」刷新应用。队伍列表可更新进度，按个人分页标注修改人。只使用 Sheets API 和公式时，表格内手改不会触发自动署名与计时。C110 分页名为 CM·C110·ID。发布前会比对自己分页的值，避免覆盖已发现的异地更改。同一 ID 请避免多人同时操作。
- 可手填个人分页 A–H 列，依次是天数 1–3、展馆、摊号、社团或企业、品名、单价、数量、状态。同一摊位首行 H 列可选择与表头语言一致的进度（未购买、在排、已购买、其他），R 列为进度备注，S 列为进度更新时间，Z 列为进度修改人。仅标记摊位时留空品名。不要改分页名称、表头、编号列或在个人数据区使用公式。
- 「CMComp 总表」通过公式实时按天、馆、摊位、品名、单价、状态合计数量和金额，并列出各成员数量。勾选额外安装的原生宏后重新打开表格，可从 CMComp 菜单刷新总表。若已有绑定脚本或未获脚本授权，可只使用公式。
- 网站不提供公用的 Google OAuth 客户端。使用自己或队伍的 Google Cloud 项目启用 Sheets API，创建 Web 类型 OAuth 客户端，在获准 JavaScript 来源中添加「本地设置 → Google 表格 · 自用 OAuth」显示的地址。若项目处于测试阶段，将使用者添加为测试用户。每位使用者在自己的浏览器中保存该项目的公开客户端 ID，不要填写客户端密钥。配额归所选项目，客户端 ID 不随队伍邀请分发。留空保存可清除。浏览器使用 [Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model) 获取本次访问令牌，刷新或过期后需重新连接。
- 可选的[原生宏](https://developers.google.com/apps-script/manifest/sheets)需要在项目中启用 Apps Script API，安装者需允许[脚本项目访问](https://developers.google.com/apps-script/api/how-tos/enable)。只向新建的[绑定脚本](https://developers.google.com/apps-script/api/how-tos/manage-projects)写入宏。

## GitHub 加密表格

适合出发前分工。在「我的队伍 → GitHub 加密表格」填写已有初始提交的共享私有仓库、个人令牌和队伍约定的长密钥。建议单独建立数据仓库，成员使用各自的 Contents 读写令牌。密钥通过仓库以外的渠道交换。令牌和密钥仅在当前会话中使用。

- 首次连接先拉取表格。每人维护个人清单，选择摊位和关联购物项发布。默认创建 cmcomp-data 分支，每人在 `cmcomp/C109/members/<login>.enc.json` 维护一张表。图片保留可共享链接，进度及进度备注随摊位分享，个人备注按选择发布。
- 每次写入生成 16 字节随机盐和 12 字节随机 IV，以 PBKDF2-SHA256 迭代 600,000 次派生 AES-256-GCM 密钥。解密绑定仓库名、分支和路径。搬迁前先用原配置和密钥取回数据。提交者、文件名、时间和历史版本仍可见。
- 在队伍列表内改动进度会写入自己的加密文件。首次拉取后可用共享口令离线打开缓存的加密快照。可在发布时选择「本次连接自动同步」，只同步选定的本机摊位及后续购买项，备注沿用发布选择。重联网后自动同步，前台每两分钟拉取。若自己的远端版本变化会暂停。断开或刷新后需重新连接并确认范围，未同步更改保留在个人库。多人有仓库写权限，共享密钥不能限制成员改写别人的文件。发生版本冲突时拉取核对再发布。需要实时推送时建议使用队伍服务。

## 同步技能

新电脑可从项目根目录安装，使用 `mkdir -p ~/.codex/skills && cp -R skills/cmcomp-sync ~/.codex/skills/`。在 Codex 新会话中打开已登录队伍，输入「用 $cmcomp-sync 更新当前队伍已星标摊位的 C109 品书」。先在[本地设置中连接 MCP](agent.md)，保持目标窗口打开。需要更新时开启写入。技能按调用执行，无后台定时任务。

使用「从 Circle 更新」后即可按星标查找品书。浏览器访问 Circle.ms 每次最多补查 3 页，6 小时去重，遇到平台限制停止。网页不可见或无法确认场次时保留原记录。技能写入原帖和可选图片链接，保护本地上传。详细步骤见 [SKILL.md](../skills/cmcomp-sync/SKILL.md)。

外部 Agent 用 `search_circles` 查询星标，用 `scan_menus` 获取候选，通过 `update_menu` 写入已核实的链接，再用 `get_circle` 回读。内置的「从社交媒体寻找品书」和「从 Circle 更新」仍可独立使用。

## 部署与迁移

跨设备访问需要部署可达的服务。127.0.0.1 仅指当前设备。Node 进程分别支持 HOST、PORT，队伍数据目录用 DATA_DIR 指定。网页端设置 TEAM_SERVER 为队伍 API 的外部 HTTPS 地址，队伍端设置 CMCOMP_ORIGINS 为逗号分隔的网页来源。

队伍接口和实时事件流仅在本机回环地址允许 HTTP。旧配置若指向远程 HTTP 地址，可从「更改队伍服务器」进入并填写 HTTPS 地址。离线更改按服务器地址、成员和届次分别保存，切换地址前应先核对同步状态。

客户端收到写入结果并完成本地事务后，在下一次写入中通过 `X-CMComp-Ack` 确认上一条操作。反向代理如限制请求头，需允许该头。服务端在确认七天后分批清理回执，尚未确认的记录继续用于重放去重。队友删除摊位或物品后，无法应用的离线编辑会保留在本机供展开核对，其他编辑继续同步。

从逐件状态升级时，旧版已购商品会按原数量计入结算，已有的明确数量优先。若在更早的升级中已删除逐件状态，单凭摊位汇总无法还原部分购买记录，需要参考迁移前的快照。已有 Apps Script 部署需更新 `google-apps-script/Code.gs`，才能在只修改后续商品行备注时继承摊位进度。

服务器克隆私有仓库后运行 `docker compose up -d --build`。默认提供同源网页和 API。仅部署队伍端可设置 CMCOMP_MODE=team，仅部署网页可设置 CMCOMP_MODE=web 并指定 TEAM_SERVER。默认在服务器本机 4317 监听，使用 HTTPS 反向代理把站点根路径转发至 http://127.0.0.1:4317，允许 16 MiB 以上的请求体。需要调整绑定地址、宿主机端口、数据目录时分别设置 CMCOMP_BIND、CMCOMP_PORT、CMCOMP_DATA。也可以直接按开头的 Node 步骤部署。数据库由单实例使用，勿让多台主机同时写共享目录。

### 原机更新 Docker 镜像

保留原来的 `/data` 挂载（Compose 默认是宿主机的 `./data`），使用新镜像重新创建容器即可。源码部署运行 `docker compose up -d --build`。不要删除数据卷或同时运行两个写入同一数据库的服务。更新前请为完整快照及 SQLite 事务留出磁盘空间。

`team` 和 `combined` 遇到需要升级的旧库时，会在接受请求前锁定写入，把包含 WAL 中已提交记录的快照保存到 `/data/backups/cmcomp-before-v<目标版本>-<摘要>.sqlite`，校验快照后再执行迁移。表结构、内容转换和版本号一起提交。新库、普通重启及纯网页模式均不会生成升级快照。同一份数据库重试失败时复用内容一致的快照。快照含所有成员凭据和私人需求，请限制访问并另存异机备份。旧快照不会自动删除。

若升级失败，先查看 `docker compose logs --tail=100 cmcomp`。备份失败会阻止迁移，迁移或完整性校验失败会自动回滚数据库事务，容器中断后 SQLite 也会在重新打开时恢复。新版进程会退出，修复挂载权限、空间或程序问题后重启即可重试。若要立即恢复旧服务，可在确认迁移未提交后切回旧镜像并沿用原卷。Docker 本身不会自动切换镜像。若已经成功升级后才需要退版，保留升级后的卷并将升级前快照恢复至另一个空目录，避免覆盖升级后的新记录。

### 换机迁移

1. 迁移前让队伍暂停编辑并保存各自的恢复码。源站运行 `node scripts/backup.mjs`，容器内用 `docker compose exec cmcomp node scripts/backup.mjs`。在线快照保存在数据目录的 backups 下，含成员凭证、清单、链接及进度。不要从运行中的 WAL 库单独复制主文件。
2. 将生成的快照传至新主机空数据目录，命名为 cmcomp.sqlite，再启动服务。若目标已有数据，使用另一个空目录并切换配置，避免混入旧 WAL。外部原帖和图片链接仍依赖原站。
3. 通过新地址恢复身份，检查地图、图片和购买记录后再切换队伍入口。保留旧站快照以便回退。代码和数据库分开迁移，仓库不含本机队伍数据。

## 资料和地图

- [场馆、社团桌位与路线](venue.md) · [企业目录来源](corporate.md)
- [模型、MCP 和工具](agent.md) · [Circle.ms 开发者申请草稿](circle-api.md)

## 手机 App

在 [Releases](https://github.com/lpp12138/CMComp/releases/latest) 找到对应文件。

- Android 用 `CMComp-Android-preview.apk`。这是预览版 Release 包。工作流可通过 CMCOMP_KEYSTORE_BASE64、CMCOMP_STORE_PASSWORD、CMCOMP_KEY_ALIAS、CMCOMP_KEY_PASSWORD 四个 GitHub Secrets 复用签名。未配置密钥库时使用临时测试签名，更新前先备份个人库。若系统提示签名不一致，确认备份后再卸载旧版、安装新版并恢复。
- iPhone 的 `CMComp-iOS-unsigned.ipa` 未签名，无法直接点开安装。可以使用自己的开发签名，或在 Mac 上用 Xcode 选择自己的开发团队和设备运行。没有签名条件可继续使用网页版入队和购物。
- 首次打开后点「Circle.ms → 登录 Circle.ms」。登录状态由手机上的官网窗口保存。查看目录、更新收藏和加载新图片时需要联网。App 内置界面、地图和本地个人库可离线打开。远程图片可能需要联网重新加载。
- 手机端 Google 表格使用 Apps Script 入口。自用网页 OAuth 和已登录 Chrome 的 X 读取仍在网页版提供。队伍邀请链接默认指向公开站点，网页和 App 的个人数据分别存储。

从源码构建时先执行 `npm ci` 和 `npm run mobile`，再用 `npx cap open ios` 或 `npx cap open android` 打开工程。每次更改界面或目录读取逻辑后重新执行 `npm run mobile`。自建站点可以在构建时配置 `VITE_PUBLIC_APP_URL`，填完整的站点地址并以斜线结尾。

## 多语言 Wiki

简体中文原稿放在 `docs/wiki/`，繁体中文、日语和英语分别放在 `zh-Hant/`、`ja/`、`en/` 子目录。每种语言使用相同的文件名，正文用同目录的相对链接，图片放在各自的 `images/` 内。新增主题时同步更新 `scripts/wiki.mjs` 的页面清单。

运行 `node scripts/wiki.mjs` 检查本地文件和链接。发布前运行 `node scripts/wiki.mjs /path/to/CMComp.wiki`，将路径换成独立 Wiki 仓库的本地目录。脚本生成语言切换、分组侧栏和公开图片链接。检查 Wiki 仓库的差异后再单独提交和推送，脚本本身不会发布。更新公开版本时同步核对首页版本说明和各页预览标记。
