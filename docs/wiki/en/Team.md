# Share a shopping list with friends

**Setting up Google Sheets?** Follow the [team lead walkthrough](Apps-Script.md) from copying the template and authorizing it to inviting a friend and checking both orders.

**Received an invite?** Open the link, check the event and choose a nickname unique to this team. Once you see **Linked**, open **Team list**. You'll need internet access the first time. You can skip Circle.ms sign-in.

Phone can't open a link containing `localhost` or `127.0.0.1`? That address points back to the device opening it. For Google Sheets, open CMComp on your phone, go to **My team → Google Sheets → Apps Script**, paste the **entire invite**, enter your nickname and tap **Add**. For a team server, ask the lead for an address your phone can reach.

## How do I share what I want?

1. In Personal view, open a booth in **Menus** and choose **Purchase needs → Add items**. Give each product a row and save them together. You can also add booths directly in **Team list** without favoriting them.
2. Tap **Add to team list** in your personal library. This shares **the booth and all your requests there**. To share just one item, add that request directly in Team list and leave the rest private.
3. Ask a friend to pick the same day in **Team list**, search the booth number and check your nickname and quantities. **Remove from team list** in your personal library withdraws your contribution while keeping other members' requests.

## At the venue

| Situation | What to do in Team list |
|---|---|
| Heading to a booth | Search for the circle or product. Check the latest status and time. Tap the booth number to locate it and confirm side a or b. |
| Joined the queue | Tap **In line**. Friends can see who changed it. |
| Some items were unavailable | Choose **Other**, note what's missing and record [partial quantities](Shopping.md). |
| Everyone's items are bought | Tap **Purchased** and check each person's expenses in Team view under **Shopping**. |

**Preview features.** If you see **Save and share with team**, use it to do both together. Filter by **Open** or **In line**. In the example, 甲 is queuing for three books costing ¥1,500. The X icon on the map card opens the social profile. In older versions, open Team list to update status or follow links.

<img src="images/map.png" width="340" alt="East 1 booth ケ54a on the map, with social links, queue status, editor and quantity">

## Which setup should the lead choose?

Start from **My team** in Personal view. Everyone should use the same method.

| Your situation | Choose |
|---|---|
| Lead has Google Sheets, members just want a link | Google Sheets → Apps Script |
| You have a reachable team server and want live updates | Create team |
| Everyone can edit the spreadsheet and has Google authorization set up | Google Sheets → Your OAuth client |
| Everyone uses GitHub and you want encrypted lists in a shared repo | GitHub encrypted table |

### One Google spreadsheet

The lead sets up once on a computer. Members can join by phone without a Google account.

1. Under **Google Sheets → Apps Script → First-time setup for team leads**, tap **Copy Google Sheets template**. Make **one copy for the whole team**. If unavailable, install manually as shown or ask the site owner to configure the template.
2. In the copy, open **Extensions → Apps Script**. Choose **Deploy → New deployment → Web app**. Run as **Me**, allow **Anyone** and authorize the deployment. Keep the spreadsheet private.
3. Copy the web app URL ending in `/exec`. Refresh the spreadsheet, choose **CMComp → Set up and view connection** and paste the URL. Menu language follows your Google account.
4. Paste the complete result including `#key=` into **Team connection link** in CMComp, enter a nickname and tap **Add**. Use **Copy team invite link** and send it privately. Anyone with this link can read and edit team data.

Each member has a tab. The summary combines matching items. To edit the spreadsheet directly, request edit access. Choose **CMComp → Set my editor name** in the copy, then use the column H status dropdown and column R notes on your tab. Status choices match the headers. The app displays them in each person's language. Keep tab names, headers and ID columns intact.

**Slow sync?** Close the dialog and keep working. CMComp checks roughly once per minute in the foreground. You can also use **Pull full team table**. Offline edits wait locally for a retry. After closing the page, reconnect with your original link and nickname. If edits conflict, check the latest entries before reapplying any missing changes.

### Team server

Tap **Create team**, check the **Team server** address and enter a team name and nickname. Once you're in, tap the team name and **Copy invite link** to invite friends. They can also use **Join team** with the same address, invitation code and their nickname. A static website needs a separate team service.

- **Personal recovery link** — In **My team**, choose **Copy personal recovery link**. Open it on the other device or paste it into **Restore identity** and confirm the server. Older codes still work with a server address. Keep the link as private as a password.
- **Sync personal purchases** — Enable sync on the original device and wait for confirmation. Select sync when restoring on the other device to merge purchases for this event. Teammates cannot see unshared requests. Server administrators can read them. Photos and personal notes stay local. Use **Sync now** in **My team** to retry and check the last successful sync. If the same item differs without a common sync history, choose which edits to keep.
- **Team priority** — Shared booths use the lowest nonzero Circle favorite color number among contributors. 1 is highest. You can override the number, clear priority or return to automatic updates.

### Your own Google authorization

In **Settings → Google Sheets · Your OAuth client**, save the team's public client ID. Go to **My team → Google Sheets → Your OAuth client**. Paste the shared spreadsheet URL, enter a unique nickname as your tab ID and tap **Add**. Authorize with an editor account. Choose **Set up spreadsheet** or **Create my sheet** as prompted. Reconnect when authorization expires. With OAuth alone, direct edits in Sheets won't automatically record the editor and time. Update status in CMComp instead.

### Encrypted GitHub table

Prepare a private repository with at least one file, grant teammates read/write access and agree privately on a team key. In **GitHub encrypted table**, everyone enters the same repository, branch and key, plus their **own** repository read/write token. The first connection only reads data. Choose **Select and publish my table**, review selected booths and notes, then publish. Offline snapshots are read-only. Reconnect to edit.

[Purchases and expenses](Shopping.md) · [Guide home](Home.md) · [Circles and menus](Catalog.md) · [Troubleshooting](Troubleshooting.md)
