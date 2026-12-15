# Team lead walkthrough — one Google spreadsheet for everyone

The lead sets up the team once on a computer with a Google account. **Make one copy for the whole team.** Each member gets a tab when they join. A summary tab combines orders by product. Members using CMComp can skip Google accounts, OAuth client IDs and Circle.ms sign-in.

Already have an invite? [Join and share requests](Team.md). This example uses a C109 team called 冬日小队 (Winter Team). Screenshots use sample data. Diagrams highlight the important controls. Use your own generated links throughout.

## 1. Open the team lead settings

Open [CMComp on the web](https://lpp12138.github.io/CMComp/) on your computer and check that the event is C109. Tap **My team**, then **Google Sheets**.

<img src="images/gas-team.png" width="400" alt="Select Google Sheets below Create team and Join team">

Choose **Apps Script**. Expand **First-time setup for team leads** at the bottom. Leave the link and nickname blank for now. If your app opens the connection form directly, expand the same section there.

<img src="images/gas-setup.png" width="415" alt="Expand First-time setup for team leads and choose Copy Google Sheets template">

## 2. Copy the template into the lead's account

1. Choose **Copy Google Sheets template**. Check that you're signed in with the Google account you'll use to manage the team.
2. Confirm the copy on Google's page. If you see a read-only preview, choose **File → Make a copy**.
3. Open your own copy and rename it 冬日小队. Keep the spreadsheet private. Leave both CMComp and the spreadsheet open.
4. In **your copy**, choose **Extensions → Apps Script**. The template includes the script. Go straight to step 3 when the editor opens.

<details>
<summary>Missing the template button or unable to copy it?</summary>

Look for **Create a spreadsheet** under **First-time setup for team leads**. If the template button is present, first expand **Can’t copy the template? Install the script manually**.

1. Create a blank spreadsheet and open **Extensions → Apps Script**.
2. Return to CMComp and click **Copy deployment script**. If clipboard access fails, expand Code.gs and select and copy its contents.
3. Replace the sample code in Code.gs in the **new blank project**, then save. Existing teams should follow the [upgrade instructions in Chinese](../../maintenance.md#google-表格) to preserve data.

</details>

## 3. Deploy and authorize

At the top right of the Apps Script editor, choose **Deploy → New deployment**. Click the gear beside **Select type** and choose **Web app**.

<img src="images/gas-deploy.png" width="560" alt="Web app settings with Execute as set to Me and Who has access set to Anyone">

- **Execute as → Me.** The script accesses this spreadsheet for the team. Only the lead needs to authorize the deployment.
- **Who has access → Anyone.** Choosing “Anyone with a Google account” would require members to sign in. This controls access to the web app. Leave spreadsheet sharing unchanged.

Click **Deploy**. If prompted, select **Authorize access**, choose the account that copied the template, check the project and permissions and click **Allow**. If Google says it hasn't verified the app, check that the project belongs to the copy you just made. Review the code and permissions. Only if you trust that project, open **Advanced** and select it to continue. If organization policy blocks deployment or **Anyone** is missing, restart from step 2 with an account that permits it or [choose a different team setup](Team.md).

When deployment finishes, click **Copy** under **Web app → URL**. The address ends in `/exec`. The deployment ID, library URL and `/dev` test URL won't work here. If you closed the dialog, use **Deploy → Manage deployments** to find the URL again.

For details, see Google's [web app deployment guide](https://developers.google.com/apps-script/guides/web?hl=en) and [authorization instructions](https://developers.google.com/apps-script/guides/services/authorization?hl=en).

## 4. Generate a team connection link in the spreadsheet

Refresh the 冬日小队 spreadsheet and wait for **CMComp** in the top menu. Choose **Set up and view connection**, paste the `/exec` URL and click **OK**. If another authorization prompt appears, review and complete it, then open the same menu again.

<img src="images/gas-init.png" width="530" alt="In the copy, choose Set up and view connection from CMComp and paste the web app URL ending in /exec">

In **CMComp · Team connection**, click the text box, select all and copy the **entire link including `#key=` and the key after it**. Look for the summary tab named **CMComp 总表**, even when your column headings are in English. Personal tabs appear as members join.

The menu follows your Google account language. Look for “初始化并查看连接信息” in Simplified Chinese, “初期設定と接続情報” in Japanese or “初始化並查看連線資訊” in Traditional Chinese. The language at initial setup determines spreadsheet headers and status options. Each person can choose their own CMComp interface language.

<img src="images/gas-links.png" width="560" alt="Paste deployment URL into Sheets, keyed connection link into CMComp, and share the invite copied from CMComp with teammates">

## 5. Join as the team lead

Return to the CMComp window from step 1. Paste the complete link into **Team connection link**, enter 小夏 as the example nickname and tap **Add**.

<img src="images/gas-join.png" width="410" alt="Enter the connection link with its key and nickname 小夏, then choose Add">

Look for the green **Linked** badge, team name 冬日小队 and **CM·小夏**. Zero booths is normal for a new team. Return to the spreadsheet and check that your personal tab has appeared.

## 6. Invite a teammate

In the linked team panel, tap **Copy team invite link**. Send it privately to teammates. Anyone with the complete invite can read and edit team data. Keep it and screenshots containing the key out of public channels.

<img src="images/gas-invite.png" width="420" alt="Check Linked and the personal tab, then copy the team invite. Below are controls to open the summary and pull the team table.">

1. Ask a friend to open the invite, check the event, enter 小林 and tap **Add**. CMComp clears the key from the address bar. To forward the invitation, use **Copy team invite link** again.
2. If the link opened a browser but your friend prefers the app, choose the same event in the app and open **My team → Google Sheets**. Paste the **entire original invite** into **Team connection link**, enter the nickname and tap **Add**.
3. Check the spreadsheet for both **CM·小夏** and **CM·小林**. **Use a different nickname for each person and reuse your own when changing devices.** Identical names share a tab. Choose 1–32 characters using letters, numbers, periods, underscores or hyphens.

## 7. Try a two-person order before the event

Choose the same day and booth. You can substitute your own items for the sample order.

1. 小夏 opens the booth in **Menus → Purchase needs → Add items**. Enter two rows for **New book** (two at ¥500 each) and **Badge** (one at ¥300). Save, then choose **Add to team list**.
2. 小林 opens the same booth in **Team list** and requests one book with the same name and ¥500 price. Include variants in product names so they're easy to tell apart.
3. 小夏 opens the team panel, taps **Pull full team table**, then **Open Google Sheets · Real-time summary**. Check both personal tabs against the summary.

<img src="images/gas-summary.png" width="560" alt="Two books and a badge for 小夏 plus one book for 小林. Summary shows three books and one badge, four items totaling ¥1,800.">

**Expected result.** Two product rows, three books and one badge, **4 items totaling ¥1,800**. 小夏 has three items on one tab and 小林 has one on the other.

Ask 小林 to set the booth to **In line**. After refreshing, 小夏 should see the nickname 小林 and the time of the change. For a [partial purchase](Shopping.md), record quantities by row. Mark the booth **Purchased** once everyone has everything.

## Common questions

**Can we edit directly in Sheets?** Give spreadsheet edit access individually to people who need it. Each editor should choose **CMComp → Set my editor name** and enter their team nickname. Change status in column H or progress notes in R on your own tab. Wait for the script to record the time in S and name in Z. Price or quantity changes alone leave the status time unchanged. Keep headers, IDs and tab names intact. The script updates the summary automatically.

**Missing the CMComp menu?** Open your own copy in a desktop browser, refresh and wait. If several accounts are signed in, try a window signed in only as the lead. For manual installation, confirm that the script was saved in the project attached to this spreadsheet.

**Can't join or prompted to sign in?** Recheck both deployment options in step 3. Copy the full link with its key again from the spreadsheet menu. Viewing connection details again reuses the existing key. A spreadsheet URL or plain `/exec` URL alone can't join a team.

**Missing new data?** Check the team, event and day on both devices. Confirm the requests were shared. The foreground app checks roughly every minute. You can also use **Pull full team table**. Check rows and timestamps before adding anything again.

**Do I need a new team when the script changes?** Back up the spreadsheet and script, then [update the bound script (Chinese)](../../maintenance.md#google-表格). Under **Deploy → Manage deployments**, select the existing deployment, click the pencil, choose a new version and deploy to keep the URL. If you created another deployment, use **CMComp → Update web app URL** in Sheets, enter the new `/exec` URL, reconnect and send fresh invites. Changing the URL keeps the existing key. Follow [Google's deployment instructions](https://developers.google.com/apps-script/concepts/deployments?hl=en) to archive unused deployments.

[Team guide](Team.md) · [Purchases and expenses](Shopping.md) · [Guide home](Home.md)
