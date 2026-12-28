# CMComp · Comic Market 采购助手

**简体中文** · [English](README.md) · [日本語](README.ja.md) · [繁體中文](README.zh-Hant.md) · [한국어](README.ko.md)

在一处整理摊位、核对品书、和队友同步代购，并导出离线地图与购买清单。

[打开网页版](https://lpp12138.github.io/CMComp/) · [获取应用](https://github.com/lpp12138/CMComp/releases/latest) · [使用指南](docs/wiki/Home.md) · [MCP 接入指南](docs/wiki/MCP.md)

**第一次用？** 无需登录账号，也无需配置 AI 或 Circle.ms。点击**添加第一个摊位**，输入 **星屑工房** 与 **C109 · Day 1 · 東1 · ケ54a**，再点**保存并添加物品**，记入 2 本新刊（每本 ¥500）和 1 个徽章（¥300），清单会立刻显示合计 ¥1,300。详情见[快速上手](docs/wiki/Getting-Started.md)。

**收到队友邀请？** 打开队长发来的队伍邀请链接，输入唯一的**队内昵称**，再切换到同一天即可看到队伍清单，同样无需登录或配置 AI。详情见[组队协作](docs/wiki/Team.md)。

## 收集与浏览品书

- 品书是社团发布的商品价格图，不要与目录里的社团图混淆。
- 打开**品书库**后点击**从社交媒体寻找品书**，可结合已登录的 X 账号与 Bluesky 公开动态查找，先点**仅预览**核对原帖后再保存。
- 使用**连续浏览**时用方向键换摊，按 M 标为已看，下次用「只看未读」接着看，详见[目录与品书](docs/wiki/Catalog.md)。

<img src="docs/images/menus.png" width="520" alt="从社交媒体查找、预览并连续浏览摊位品书的界面">

## 可选 AI 品书助手

**本地设置 → 模型** · 接口地址 / API Key / 模型名称

- 配置模型后可在助手里直接提问，例如询问星屑工房的新刊价格，工具会检索本地清单与公开页面。
- 发送品书原图或改动清单前都会先征求确认，请勿分享你的 API 密钥。点击**测试模型连接**确认可用，本机完整版的 MCP 连接默认只读，详见[品书助手](docs/wiki/Assistant.md)与[桌面代理说明](docs/agent.md)。

<img src="docs/images/model.png" width="600" alt="模型接口设置与测试连接成功的界面">

## 团队分担与现场采购

- 队长可按[团队部署教程](docs/wiki/Apps-Script.md)快速建队并分发链接。
- 点击**保存并分享给队伍**会同步你在该摊位的全部需求，包括新刊与徽章，避免漏买。
- 现场排队时可随时标记已买或部分买到，例如先拿下 2 本新刊而徽章缺货，详见[现场采购](docs/wiki/Shopping.md)。

<img src="docs/wiki/images/gas-team.png" width="460" alt="团队共享摊位采购需求与现场进度界面">

## 打印地图与离线准备

**摊位地图 → 打印地图** · **购买列表 → 导出筛选列表 CSV**

- 出发前在安装版中[连接 Circle.ms](docs/wiki/Catalog.md)，打开 **本地设置 → 缓存 → 预缓存社团资料**，把 C109 社团资料提前存到本机。
- 打开地图中的打印视图，按需导出适合打印的 PDF、单页或打包 PNG、可离线点击标记的**交互式 HTML**，以及按条件筛选的 CSV。
- 网页版需要联网才能打开，出发前请先导出离线文件，并在另一台设备留存备份，详见[离线与备份](docs/wiki/Offline.md)。

<img src="docs/images/export.png" width="900" alt="打印地图与多格式导出预览界面">

---

遇到问题可查看[故障排查](docs/wiki/Troubleshooting.md)或[开发说明](docs/maintenance.md)。本项目为非官方工具，源码采用 [MIT 许可](LICENSE)，场地地图与企业信息等第三方版权归[会场方](docs/venue.md)与[相关版权方](docs/corporate.md)所有。
