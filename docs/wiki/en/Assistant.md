# Menu assistant

You can use the To buy and Favorite menus shortcuts without an API key because both read your local list directly. Preference recommendations send a request to the model only when a model is configured and you are in Personal mode, and otherwise filter locally from your preferences and favorite circles. Shortcuts only list matching booths, so open [Shopping](Shopping.md) to check your yen totals.

[Connect a model and search](#connect-a-model-and-search) · [Vision consent and write approval](#vision-consent-and-write-approval) · [Example questions and day filters](#example-questions-and-day-filters) · [Privacy, memory, and errors](#privacy-memory-and-errors) · [Local MCP connection](#local-mcp-connection)

## Connect a model and search

**Settings → Model** · API address / API Key / Model name

1. Click **Go to model settings**, then open **Model** inside **Settings** and enter your **API address** and **Model name** (leave the key blank for passwordless local servers).
2. Click **Fetch models** and pick one from **Select a model**, then click **Test model connection** until you see the connected status.
3. Click **Save and open Menu Assistant**. Choose a **Web search protocol** when you want live web lookups, and connect your official catalog in [Catalog](Catalog.md) for current event verification.

> The model interface must support Chat Completions with tool calling, and Test model connection only checks basic chat replies. When you use Menu assistant, your questions, tool results, and any approved full-size menus or enabled starred circle cuts are sent to your chosen provider. Keep your API key secret, as it stays only for the current window by default, and checking Remember the model key on this device saves it in plain text locally without including it in Personal backup.

## Vision consent and write approval

Full-size menu images and circle cuts have separate controls. Before reading a menu price image, the assistant shows a preview and waits for you to click **Send this image**. For preference analysis, turn on **Allow the assistant to read starred circle cuts** under **Assistant permissions**, or leave it off to share only circle names.

Every write action—such as starring circles, adding purchases, or saving menu links—shows its exact changes first. Click **Confirm modification** to apply or **Reject this** to cancel. Merged maps stay read only.

## Example questions and day filters

Try asking “Find my favorite circles that already have menus”, “Group by Circle to summarize purchase lists and budgets”, or ask it to read the menu for 星屑工房 and list the two ¥500 books and ¥300 badge. For day-specific discovery, ask for a Day 1 circle by topic and count. Unverified web leads appear separately so you can click **Check catalog** and then **Locate on map**.

## Privacy, memory, and errors

Model keys stay in the current tab unless you check **Remember the model key on this device.**, and personal backups never include keys. Open **Local memory** to toggle **Use saved memories** or **Resume last chat** (keeps the last 12 text messages), use **Add memory** for preferences, or click **Clear local memory**. Never store passwords or keys there.

If a reply stalls or times out, click **Stop generation** or **Clear chat** and try again. For persistent issues, check [Maintenance and support](../../maintenance.md#用源码启动).

## Local MCP connection

In the full local edition, open **MCP tool connection** under **Links**, check **Enable local MCP connection.**, optionally enable **Allow MCP to write to the current list**, and click **Save settings**. Run **Test local MCP** until **Check passed** appears, then use **Copy JSON** or **Copy Codex configuration.** for your client. Use **Re-generate key** whenever you need to rotate credentials.

[Back to Home](Home.md) · [MCP setup guide](MCP.md)
