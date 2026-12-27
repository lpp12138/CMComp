# CMComp · A shopping companion for Comic Market

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-Hant.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

Find circles’ menus on X and Bluesky, ask AI to read the prices, and split the shopping with friends. Before you go, print your booth map and shopping list together or save a searchable map for your phone.

[**Open the web app**](https://lpp12138.github.io/CMComp/) · [Download the app](https://github.com/lpp12138/CMComp/releases/latest) · [Quick start](docs/wiki/en/Getting-Started.md) · [Wiki](https://github.com/lpp12138/CMComp/wiki/Home-en) · [MCP setup guide](docs/wiki/en/MCP.md)

| What would you like to do? | Start here |
| --- | --- |
| [Find menus](#find-menus) | Check which Circle.ms favorites are still missing a menu. |
| [Connect AI](#connect-ai) | Read menus and estimate costs with the built-in assistant, or connect Codex via MCP. |
| [Shop as a team](#shop-as-a-team) | Invite friends, group requests by person, and see who’s in line. |
| [Export maps and lists](#export-maps-and-lists) | Print on A4, save images, search an interactive map, or settle expenses with a CSV. |

**First time here?** You can add items manually and join a team in the web app without signing in to Circle.ms or setting up AI. The default event is **C109**. Select the day you’ll attend first.

## Find menus

A **circle cut** is the catalog thumbnail for a creator or group. A **menu** is the image they post showing new releases, merchandise, and prices. If you have a long list of favorites, you can limit your search to booths still missing a menu.

1. **Choose booths.** In **Menus**, select **Refresh from Circle** to sync your favorites. You can also add a booth manually and enter the circle’s X or Bluesky profile URL.
2. **Search in bulk.** Open **Find menus on social media**, check **Only starred** and **Missing menus only**, then select **Preview only**. Open the original posts to check the event, booth number, and images.
3. **Build your list as you browse.** Switch to **Continuous browsing**. Use ← and → to move between booths and press M to mark a menu as read. Select **Add items** to enter several purchases at once. Next time, check **Only unread** to pick up where you left off.

<p align="center">
  <img src="docs/images/en/menus.png" width="520" alt="Menu search with a model connected and both filters selected to preview starred booths with missing menus">
</p>

You can preview public Bluesky posts without a model. Searching X requires signing in. The hosted web app also needs the browser extension for X. To sync Circle.ms favorites on a phone, use the standalone app. You’ll need to sign the iPhone app yourself. [Choose a platform](docs/wiki/en/Getting-Started.md) · [Connect accounts and find menus](docs/wiki/en/Catalog.md)

## Connect AI

**Built-in Menu Assistant**

Open **Settings → Model** and enter your provider’s API address and API key. Select **Fetch models** to choose a model or enter its ID manually. Select **Test model connection**, then **Save and open Menu Assistant**. The address and model ID below are examples.

<p align="center">
  <img src="docs/images/en/model.png" width="600" alt="Model settings with a sample API address and model ID and an empty API key field">
</p>

| Try asking | What you’ll need |
| --- | --- |
| Read my first starred menu and list the items and prices. | Choose a model that can read images. Check the preview before confirming the upload. |
| Group the items I still need by circle. How much cash should I bring in yen? | Enter unit prices, quantities requested, and quantities already purchased. |
| Search Circle for Blue Archive circles on Day 2. | Connect to the Circle.ms catalog in your personal workspace. |

AI can also **check multiple posts at once**. Return to **Find menus on social media**, preview the results, and select **Apply verified matches**. If your provider supports web search, you can also search by circle name. When names overlap, check the account and booth number.

The connection test checks basic chat only. To query your list, the model must support tool calling through a Chat Completions-compatible API. Your questions and query results go to the model provider you choose. [Assistant setup and examples](docs/wiki/en/Assistant.md)

**External AI clients**

In the full local version, open **Settings → Links → MCP tool connection**. Enable the connection, copy the configuration, and keep the window open. Access is read-only by default. [Connect Codex or another MCP client](docs/agent.md)

## Shop as a team

- **Team leaders** — Open **My team → Google Sheets → Apps Script**, follow the [setup walkthrough](docs/wiki/en/Apps-Script.md), and share the invite link. Each member gets a separate sheet. The summary sheet combines everyone’s requests automatically.
- **Team members** — Open the invite link and choose a nickname unique to your team. No Google account is required. In **Menus**, selecting **Add to team list** shares **all your requests for that booth**. To ask for just one item, add it directly in **Team list**.
- **At the venue** — Select **In line** when you join a queue so teammates know who’s waiting. If you only get part of the order, [record the quantity purchased for each item](docs/wiki/en/Shopping.md). Update those counts when you get the rest, then select **Purchased**. [Other ways to set up a team](docs/wiki/en/Team.md)

<p align="center">
  <img src="docs/wiki/en/images/gas-team.png" width="460" alt="Options to create or join a team, use Google Sheets, or share an encrypted spreadsheet through GitHub">
</p>

## Export maps and lists

Open **Map → Print map** to combine map pages and shopping lists in one document. Choose **Text only** or **With thumbnails** for the list. Add a text box with your meeting time and location.

<p align="center">
  <img src="docs/images/en/export.png" width="900" alt="Print preview of East Halls 1–3 with Interactive HTML selected as the export format">
</p>

| Goal | Choose | Result |
| --- | --- | --- |
| Bring a paper map | Print or A4 PDF | The current page or the full set of maps and shopping lists |
| Share maps in a group chat | PNG | One image for a single page or a ZIP archive for multiple pages |
| Find a booth on your phone | Interactive HTML | A file you can zoom and search by booth or item |
| Settle expenses | Shopping list → Export filtered list as CSV | Filtered rows showing who requested each item, unit price, quantities purchased and remaining, and amount spent |

**Changing devices or moving from the web app to the standalone app?** Each stores its own personal library. Open **Circle.ms → Backup or migrate personal data → Export personal backup** to save a JSON file for each event. No sign-in is required. The backup includes your personal list, notes, and locally saved images. Model keys and team credentials stay out of the backup. [Restore a backup and check offline access](docs/wiki/en/Offline.md)

---

[Troubleshooting](docs/wiki/en/Troubleshooting.md) · [Development and deployment](docs/maintenance.md) · [MIT license](LICENSE)

CMComp is an unofficial project. The [venue materials](docs/venue.md), [corporate exhibitor catalog](docs/corporate.md), and circle images belong to their respective rights holders.
