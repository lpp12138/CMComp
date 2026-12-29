# CMComp · Comic Market Shopping Companion

[简体中文](README.zh-CN.md) · **English** · [日本語](README.ja.md) · [繁體中文](README.zh-Hant.md) · [한국어](README.ko.md)

Organize booths, collect creator menus, coordinate team shopping, and export offline maps and lists in one place.

[Open web](https://lpp12138.github.io/CMComp/) · [Get app](https://github.com/lpp12138/CMComp/releases/latest) · [Guide](docs/wiki/en/Home.md) · [MCP setup guide](docs/wiki/en/MCP.md)

**Shopping on your own?** No login, AI, or Circle.ms account is needed. Select **Add your first booth**, enter **星屑工房** and **C109 · Day 1 · 東1 · ケ54a**, then choose **Save and add items**. Add two new books at ¥500 each and one badge at ¥300 to see the ¥1,300 total right away. See [Getting Started](docs/wiki/en/Getting-Started.md).

**Got an invite?** Open the team link from your lead, enter a unique **Team nickname**, and switch to the same event day to view shared requests without any login or AI setup. See [Team](docs/wiki/en/Team.md).

## Collect and Browse Menus

- A menu is a creator's price image, distinct from a catalog cut.
- Open **Menus** and select **Find menus on social media** to search across your signed-in X session and Bluesky, then choose **Preview only** to verify original posts before saving.
- Use **Continuous browsing** with arrow keys and M to mark seen booths quickly. See [Catalog and Menus](docs/wiki/en/Catalog.md).

<img src="docs/images/en/menus.png" width="520" alt="Finding, previewing, and continuously browsing booth menus from social media">

## Optional AI Menu Assistant

**Settings → Model** · API address / API Key / Model name

- Ask natural questions such as what new books 星屑工房 sells, and the assistant checks your local list and public pages with built-in tools.
- It asks before sending a full-size menu or editing your data, and you should never share your API key. Run **Test model connection** to verify setup. The full local version gives MCP clients read-only access by default. See [Assistant](docs/wiki/en/Assistant.md) and [Agent Guide](docs/agent.md).

<img src="docs/images/en/model.png" width="600" alt="Model interface settings with a passing connection test">

## Team Shopping on the Floor

- Team leads can set up a shared sheet using the [Apps Script Guide](docs/wiki/en/Apps-Script.md).
- Choosing **Save and share with team** syncs all of your requests at that booth, including the badge, so nothing gets missed.
- Track queues and partial pickups on the floor, such as buying both new books while the badge is sold out. See [Shopping](docs/wiki/en/Shopping.md).

<img src="docs/wiki/en/images/gas-team.png" width="460" alt="Shared booth requests and live queue progress for a team">

## Print Maps and Offline Prep

**Map → Print map** · **Shopping list → Export filtered list as CSV**

- In the installed app, [connect to Circle.ms](docs/wiki/en/Catalog.md) and open **Settings → Cache → Cache circle details** to save C109 circle details on your device before you leave.
- Open the print view from the map to export print-ready PDF, PNG images, clickable **Interactive HTML**, or a filtered CSV list.
- Because the hosted web app requires a network connection to open, export offline files before event day and keep a separate backup on another device. See [Offline and Backup](docs/wiki/en/Offline.md).

<img src="docs/images/en/export.png" width="900" alt="Print map layout with PDF, PNG, and Interactive HTML export options">

---

Need help? Check [Troubleshooting](docs/wiki/en/Troubleshooting.md) or [Development](docs/maintenance.md). This is an unofficial project released under the [MIT License](LICENSE). Third-party venue maps and exhibitor rights belong to the [venue](docs/venue.md) and [rights holders](docs/corporate.md).
