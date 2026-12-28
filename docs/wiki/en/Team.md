# Team Collaboration

When you team up, everyone shares live booth progress while managing their own purchase requests. Creating or joining a team does not require Circle.ms or AI. You only need a network connection to open the hosted web app.

> **Google Sheets · Apps Script**
>
> To join a team with an invite, go to My team → Google Sheets → Apps Script without needing to sign in to Google. Paste the full Team connection link, enter a unique Team nickname, and press Add to join and create your sheet. Afterward, check the Team list to make sure you are viewing the same event and day as your teammates.

[Choose a Team Mode](#choose-a-team-mode) · [Create and Join a Team](#create-and-join-a-team) · [Keep Links and Credentials Safe](#keep-links-and-credentials-safe) · [Ask a friend to pick up just the books](#ask-a-friend-to-pick-up-just-the-books) · [Edits and On-Site Queueing](#edits-and-on-site-queueing) · [Offline Edits and Reconnecting](#offline-edits-and-reconnecting)

## Choose a Team Mode

Open **Team service** and pick the option that fits your group.

- **Team server** — Best when your group runs a reachable server. Progress updates live, and offline edits queue until you reconnect.
- **Google Sheets (Apps Script)** — The lead deploys a script and shares one link so teammates join without signing in to Google. See the [Apps Script guide](Apps-Script.md).
- **Google Sheets (Your OAuth client)** — Enter your own Google OAuth client ID in settings and sign in with Google to read and write your personal sheet.
- **GitHub encrypted table** — Each member uses a **Personal GitHub token** and a **Team shared key** to encrypt data locally. You can also open the last saved snapshot offline in read-only mode.

## Create and Join a Team

1. Open **Team service**, select **Create team**, and fill in **Team server**, **Team name**, and **Your nickname**.
2. Open **My team** and select **Copy invite link** to invite teammates.
3. Teammates open the link or choose **Join team** and enter their nickname.

For Google Sheets with Apps Script, paste the full link into **Team connection link**, enter a unique **Team nickname**, and select **Add**. You are connected once the **Team list** shows your teammates and shared booths.

## Keep Links and Credentials Safe

- **Invite links and team keys** — An Apps Script link contains the team key, which grants read and write access. Share it only with teammates.
- **Personal recovery link** — In **My team**, choose **Copy personal recovery link**. Open it on the other device or paste it into **Restore identity** and confirm the server. Older codes still work with a server address. Keep the link as private as a password.
- **Sync personal purchases** — Enable sync on the original device and wait for confirmation. Select sync when restoring on the other device to merge purchases for this event. Teammates cannot see unshared requests. Server administrators can read them. Photos and personal notes stay local. Use **Sync now** in **My team** to retry and check the last successful sync. If the same item differs without a common sync history, choose which edits to keep.
- **Team priority** — Shared booths use the lowest nonzero Circle favorite color number among contributors. 1 is highest. You can override the number, clear priority or return to automatic updates.
- **GitHub token and shared key** — Never share your **Personal GitHub token**. The **Team shared key** stays only in the current session.

## Ask a friend to pick up just the books

Using Save and share with team or Add to team list from your personal list syncs every item you recorded for that booth. If you only want your teammate to buy the two ¥500 new books at 星屑工房 (C109 Day 1 東1 ケ54a) and not the ¥300 badge, keep the booth unshared by choosing Save privately. Switch to your team workspace, open the Team list, and use Add items directly on that booth to enter only the two books.

**Menus → Remove from team list** · [Shopping](Shopping.md)

## Edits and On-Site Queueing

Once a booth is shared, any items you add or edit later in personal mode sync automatically. On site, open **Team list** or **Map** and filter by member, hall, or status, or tap **Open** to view remaining booths.

Tap **In line** while queueing and **Purchased** when done. Teammates immediately see the new status and who updated it.

<img src="images/map.png" width="340" alt="Map view showing the on-site queue for 3 books at 星屑工房">

## Offline Edits and Reconnecting

**Team server**

If hall reception drops, the banner shows **Offline**, and you can still switch between **Pending**, **In line**, and **Purchased**. When signal returns, multiple edits collapse into one update and sync automatically.

If a teammate removed a booth while you were offline, your unsynced change stays on your device for review. Tap **Delete this local record** to clear it. To return to your previous group, select **Enter last team** in **Team service**. For sync errors, check [Troubleshooting](Troubleshooting.md).

[Back to Home](Home.md)
