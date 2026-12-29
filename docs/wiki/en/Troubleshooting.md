# Troubleshooting

When a list looks empty, totals look off, or a connection fails, check the symptoms below before clearing browser data. Manual shopping lists and joining a team do not require Circle.ms or an AI model.

[Your list looks missing](#your-list-looks-missing) · [Wrong event or active filters](#wrong-event-or-active-filters) · [Menu images versus circle cuts](#menu-images-versus-circle-cuts) · [Offline use and sync conflicts](#offline-use-and-sync-conflicts) · [Broken team invitation](#broken-team-invitation) · [Share to team failed](#share-to-team-failed) · [Partial purchase totals look wrong](#partial-purchase-totals-look-wrong) · [Missing CMComp menu in Google Sheets](#missing-cmcomp-menu-in-google-sheets) · [Model connection fails](#model-connection-fails)

## Your list looks missing

Do not clear site data first. Switch between **Personal** and **Team list**, then check the selected event and day. If you want a safety copy before making changes, open **Circle.ms → Backup or migrate personal data** and click **Export personal backup** (keys are never included). If filters are active, click **Clear filters** to bring hidden booths back. See [Getting Started](Getting-Started.md).

## Wrong event or active filters

In **Team list** or **Circles**, a search term, member, hall, progress status, or **Only starred** filter can hide booths. If you look for **星屑工房** (東1 ケ54a) on C109 Day 1 and see no matching booths, verify the event and day, then click **Clear filters**. Your booths appear right away.

## Menu images versus circle cuts

A **Circle cut** or **Circle thumbnail** comes from the catalog or **Import circle image pack** because official CSV files contain no images. A **Menu** is the booth price sheet added manually or found in the [Menu assistant](Assistant.md). Missing images right after a CSV import are expected. See [Catalog](Catalog.md).

## Offline use and sync conflicts

The hosted web app needs a network connection to open. Before the event, [connect to Circle.ms](Catalog.md) in the installed app and save C109 circles under **Settings → Cache → Cache circle details**. To search offline, switch to personal mode and open **Circles → Local circles**. Download menu images separately in advance. If you see **Not enough device storage**, remove old scopes or click **Clear all offline images** and try again. If you edited a booth offline that a teammate deleted, reconnect to review the note and click **Delete this local record** to dismiss it. See [Offline](Offline.md).

## Broken team invitation

Paste the full team connection link and make sure the invitation event matches your current event. Clear the invitation link before restoring your identity with a token. For a custom server, enter the address under **Advanced settings** in **Join team**. See [Team](Team.md).

## Share to team failed

When you click **Save and share with team**, items save to your personal list first. If sharing fails due to a drop in connection, do not add the items again. Open **Booth details** and click **Add to team list** to retry. You will see the booth appear in **Team list** once it succeeds.

## Partial purchase totals look wrong

**Daily budget and settlement** uses **Quantity bought so far** first and falls back to whole-booth progress when that field is blank. For **星屑工房** (東1 ケ54a) with two new books at ¥500 each and one badge at ¥300 (¥1,300 total), open **Edit items** and set **Quantity bought so far** to 1 if you only bought one book. Spent totals update to ¥500 immediately. See [Shopping](Shopping.md).

## Missing CMComp menu in Google Sheets

After saving the script and deploying the web app in Apps Script, refresh the spreadsheet tab so the CMComp menu appears in the toolbar. Follow [Apps Script](Apps-Script.md) to finish initialization and copy the full link.

## Model connection fails

Open **Settings** under **Model**, verify **API address**, **Model name**, and your key, then click **Test model connection**. A working setup shows a connected status. Direct browser requests require the endpoint to allow cross-origin access. Keys are not saved after closing the tab unless you enable remembering them on this device. See [Menu assistant](Assistant.md).

[Back to Home](Home.md)
