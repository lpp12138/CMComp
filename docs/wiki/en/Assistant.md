# Find booths and products with Menu assistant

Tap the floating sparkles button at the bottom right. Check the list name and event under **Menu assistant**. Drag the button away if it covers the map. The down arrow **Collapse assistant** keeps the conversation for later. **Close assistant** (×) clears it.

## Try it without a model key

In **Menus**, pick a booth and add an item you want. Open the assistant and tap **To buy** at the bottom. Tap the circle card for details or the location icon beside it to jump to the map. For records without coordinates, check the booth number.

| Shortcut | If nothing appears |
|---|---|
| To buy | Check for unpurchased items in the current list. Starred booths without items won't appear. |
| Starred menus | Star a circle with a menu picture or original post link. A booth thumbnail alone isn't enough. |
| For you | Set preferences in [Circles](Catalog.md) or star some favorites. Without a model, recommendations use local records. |

**To buy** and **Starred menus** can list local records offline. Opening original posts requires internet access. With a model configured in Personal view, **For you** asks the model for suggestions.

## Ask a question in your own words

1. Tap **Go to model settings** or open **Settings → Model interface**. Enter your API address and key. Tap **Fetch models**, filter by name or ID and select a model. If the provider has no list, enter the model ID manually. Leave the key blank for local services that require no authentication.
2. Tap **Test model connection**. Once connected with a short reply, tap **Save and open Menu Assistant**.
3. Try “Summarize my shopping list and budget by circle.” Compare the figures against your new item. The connection test checks basic chat only. Querying your list also requires a Chat Completions compatible endpoint with tool calling.
4. On a computer, press Enter to send or Shift + Enter for a new line. Tap the square **Stop generation** to interrupt a reply. The assistant uses the language of your question and preserves original circle names and booth numbers.

| Try asking | Prepare first |
|---|---|
| Find day 2 Blue Archive circles on Circle.ms | [Connect the official catalog](Catalog.md) in Personal view to find circles you haven't opened. |
| Look at my favorites and recommend 3 new circles | Star several circles you like. Optionally allow access to their cuts as described below. |
| Read the first starred menu and list items and prices | Pick a circle with a menu image and a model that accepts pictures. Review the preview, then tap **Send this image**. A post URL alone isn't enough. |

When supported, the assistant searches the public web first for recommendations and checks matches against the official catalog for the selected event. Only matched circles get cards. If you see **Web search unavailable on this endpoint**, ask it to “search my local list only” or use the connected official catalog. Some providers charge extra for search.

If your relay supports Responses search, choose OpenAI or Grok under **Web search protocol**. Google results appear separately. The assistant checks the catalog independently.

In the menu library, open **Find menus on social media**, enable **Search X with Grok** and preview up to five public handles per batch. Extra charges may apply. For circles without an X handle, select a name under **X search scope** and review the original post before linking it. Disable Grok to use the web reader.

## What can the model see?

- **Questions and query results** go to your chosen provider and may include notes and purchases. The assistant asks before sending a full menu image or changing records. Check the booth and edits before selecting **Confirm modification**. Changes to official favorites affect your real account.
- **Preference analysis** samples starred circle names by default. Enable **Allow the assistant to read starred circle cuts** in Model interface and save to automatically include image samples from up to 12 circles per batch during analysis. Simply viewing cards sends no pictures.
- **Expand circle searches** defaults to on after configuring a model. It sends search terms to look up original Japanese names and aliases. Turn it off in Model interface and save to search only the terms you type. You can adjust reasoning and the timeout below the switch. By default, expansion requests no reasoning where supported and waits up to 30 seconds. Original results appear first. Tap an alias to search it immediately or scroll to the end of the official results to continue automatically.
- **Model keys** stay in the current window by default. Enabling **Remember the model key on this device** saves the key locally in plain text. Personal backups exclude it.

## Connection problems

- **Disabled text box.** Fill in the API address and model name and choose **Save and open Menu Assistant**. Shortcuts still work without a model.
- **Connection test fails.** Check the address, model ID and key. Read the message below the test button. If the browser contacts the model directly, the provider must allow requests from this site. The full local version can use its local service.
- **Chat works but it can't find booths.** Use **To buy** to check the current list, then confirm tool calling support. To find new circles, test a search in **Circles → Official website directory**.

## Optional external assistants

Skip this section if you use only the built-in assistant. MCP lets another assistant access the list in your current CMComp window. It requires the [full local desktop version (Chinese instructions)](../../maintenance.md#用源码启动).

1. Go to **Settings → MCP tool connection** and check **Enable local MCP connection**. The first activation generates a key. Tap **Save settings**.
2. Choose **Copy Codex configuration** or **Copy JSON** as your external assistant requires. Paste into its MCP settings. Keep this configuration private because it includes the key.
3. Leave the window open. Once you see **MCP is connected**, ask the external assistant for a known booth and verify its name and table number. Only enable **Allow MCP to write to the current list** and save when you want it to make edits.

[Guide home](Home.md) · [Circles and menus](Catalog.md) · [Troubleshooting](Troubleshooting.md)
