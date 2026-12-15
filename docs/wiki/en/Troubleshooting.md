# Troubleshooting

**Missing your data? Keep browser data and the app intact.** Check the device, app and event before restoring a backup over existing records.

## Yesterday's list disappeared

1. Return to the original phone, browser and URL. The standalone app and mobile web app keep separate lists. If a new home-screen icon opens an empty list, check the original browser too.
2. Tap the gear at the top right and check **Event and display → Event**. Switch to Personal view, choose the correct day and clear searches and filters.
3. Once you find your data, [export a personal backup](Offline.md). If the data was deleted, restore an existing backup.

## Circles is empty or the official directory is missing

On mobile, open **More → Circles**. **Local circle** searches records already on this device. On first use, try adding a booth manually in **Menus**.

For C109, [connect to Circle.ms](Catalog.md) in Personal view. Mobile browsers and home-screen web apps can't directly reuse a login from another page. Use the standalone mobile app or back up your personal library on a connected computer and restore it on your phone. For other events, check whether the catalog is open.

## The map shows only numbers, or menus are missing

1. Check day and hall, clear map search and filters, enable **Booth thumbnail** in **Map layers** and zoom into individual booths.
2. Tap the correct a or b half and confirm the circle name. Thumbnails identify a booth. Look in booth details or **Menus** for items and prices.
3. Follow available social links to check the original post. For pictures missing only offline, see the [offline checklist](Offline.md). A circle may have a cut before publishing a menu.

## My phone can't open an invite

An address containing `127.0.0.1` or `localhost` points to your own phone. Check which method the lead chose.

- **Google Sheets with Apps Script.** Open a copy of CMComp reachable from your phone, then **My team → Google Sheets → Apps Script**. Paste the complete invite in **Team connection link**, enter your nickname and tap **Add**.
- **Team server.** Ask for a reachable server address and invitation code. Existing members moving devices should choose **Have a member identity? Recover across devices** to avoid a duplicate identity.

## Friends can't see my requests

1. Check that both devices show the same team name and event under **My team**. Find the booth in your personal **Menus**. Tap **Add to team list** once to share all your requests there. If it already says **Remove from team list**, leave it alone.
2. Ask a friend to open **Team list**, select the same day, clear the search and select **All members**, **All halls** and **All statuses**. The newer **Open** filter hides purchased booths.
3. If sharing failed but the personal save succeeded, retry only sharing. Adding the items again would duplicate them. In Google Sheets teams, use **Pull full team table** in team management. Check editor, time and quantities before resolving conflicting edits.
4. Matching items and quantities at the same booth confirm the sync. Your personal notes stay private.

## The amount looks wrong after a partial purchase

In **Shopping**, tap each pencil and check unit price and **Quantity bought so far**. A zero contributes nothing even if the booth is **Purchased**. Clear the field to follow the booth's status. See [Partial purchases and expenses](Shopping.md).

## The CMComp menu is missing from Google Sheets

On a computer, open the lead's **copy of the template**, refresh and wait. If multiple signed-in accounts prevent the editor opening, retry in a window signed in only as the lead. Use the spreadsheet URL for editing, deployment URL for setup and invitation for joining. See the [team lead's link guide](Apps-Script.md).

Old copies keep their original script. After the lead [updates the script (Chinese)](../../maintenance.md#google-表格) and redeploys, choose **CMComp → Refresh summary** to convert older statuses. Keep the original spreadsheet. Copying a blank template leaves past data behind.

## I can't install the web app or open it offline

Open it online over HTTPS or localhost and wait for **Ready to launch offline** in Settings. Offline features may be unavailable over plain HTTP from a computer on your local network. Standalone apps don't require a separate web installation. [Download external images separately](Offline.md).

[Guide home](Home.md) · [Assistant connection help](Assistant.md)
