# Catalog Search and Menu Browsing

Use **Circles** to search by day and filters, sync Circle.ms favorites, read menus continuously, find menus from social profiles, and check the map or exhibitors. You do not need Circle.ms or AI to add items manually or join a team. The hosted web app requires a network connection to open. For initial setup, see [Getting Started](Getting-Started.md).

[Circle.ms Sign-In and Extension Setup](#circlems-sign-in-and-extension-setup) · [Local vs. Online Search, Filters, and Favorites](#local-vs-online-search-filters-and-favorites) · [Continuous Browsing and Social Menu Search](#continuous-browsing-and-social-menu-search) · [Manual Entry, Map, and Exhibitors](#manual-entry-map-and-exhibitors)

## Circle.ms Sign-In and Extension Setup

Sign-in depends on your platform. On the desktop and mobile apps, select **Log in to Circle.ms** to sign in inside a local window that closes automatically once connected, syncing favorites, colors, and notes. On the hosted web app, direct connection works in desktop Chrome or Edge. Mobile browsers and Safari do not support direct connection, though you can still use **Select official CSV** to import favorites.

Install the extension in desktop Chrome or Edge.
1. Select [Download Chrome extension](https://github.com/lpp12138/CMComp/releases/latest/download/CMComp-X.zip) and unzip the archive to find the `CMComp-X` folder.
2. Open `chrome://extensions` (Edge · `edge://extensions`) in your browser and turn on Developer mode.
3. Choose Load unpacked and select the `CMComp-X` folder.
4. Return to CMComp and select **Connect to Circle.ms**. When you see "Browser extension connected" and "Circle.ms connected. The catalog will load in the background.", setup is complete. Select **Disconnect extension** anytime to disconnect.

## Local vs. Online Search, Filters, and Favorites

When disconnected, you can search circles you imported, added manually, or [cached in advance](Offline.md). In personal mode for C109, select **Local circles** to see them. Once connected, you can search the live official catalog by circle name, creator, genre, or booth number, such as `星屑工房` or `東1 ケ54a`.

Switch between **All** and specific days at the top, then narrow results with **Only starred**, **With menus**, or sort options. Select the star icon on any card to save favorites, and use **Refresh from Circle** to sync updates. For long lists, select **Add bookmark** to save your place, **Go to bookmark** to return, or **Delete bookmark** to remove it. Select **Load more** at the bottom to fetch the next screen.

## Continuous Browsing and Social Menu Search

**Menus → Find menus on social media**

Without setting up a model, you can still use **Web reader** with **Preview only** to check public Bluesky posts and link a post and image by hand. Reading X posts requires signing in to X. In the installed app, click **Connect to X webpage** or **Log in X and continue**, sign in inside the opened window, and it will close automatically once connected. On the hosted web app, turn on developer mode on Chrome's extensions page, load the unpacked CMComp-X folder from the release package, click **Use signed-in Chrome**, and click the extension icon until it shows ON.

Go to Menus and select Find menus on social media. Check Only starred and Missing menus only to narrow the search, then select Preview only. Open the results under Verified or Review and click View original post to check the post and image before saving. Once verified, select Apply verified matches or Link to original post to apply the menu.

Open **Continuous browsing** to review menus one booth at a time. Note that a menu image lists items and prices, while a circle cut is the catalog thumbnail. Press `←` and `→` to switch booths, press `M` to toggle **Mark as read**, and turn on **Only unread** to hide seen booths. Select **Zoom in on menu** to inspect details, then select **Add items** right from the viewer. For example, for `星屑工房` at C109 Day 1 `東1 ケ54a`, record two new books at ¥500 each plus one badge at ¥300 for a total of ¥1,300.

[Menu assistant](Assistant.md)

## Manual Entry, Map, and Exhibitors

Select **Add booth** to enter a circle manually without Circle.ms. Select **Locate** on any card to highlight its spot on the map. Open **Exhibitors** at the top to browse corporate booths, filter by hall or **Star**, and select **Refresh** after signing in to Circle.ms to load the latest list.

[Back to Home](Home.md)
