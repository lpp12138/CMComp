# Getting started

You can build a shopping plan in CMComp without logging in to Circle.ms or setting up AI. Adding booths manually, listing items, and joining a team all work right away.

## Choose your platform

To try CMComp right away, open the [hosted web app](https://lpp12138.github.io/CMComp/). You need an internet connection to open the page. Desktop Chrome and Edge can connect directly to Circle.ms through the browser extension, while Safari and mobile browsers do not support direct connection.

For offline access or a full desktop setup, download an app from the [releases page](https://github.com/lpp12138/CMComp/releases/latest). Windows works out of the box. The Mac DMG package requires the [local service](../../maintenance.md#用源码启动) to run. Mobile builds include an Android APK and an unsigned iOS package. Read the [offline guide](Offline.md) for setup details.

## Add your first booth and items

CMComp opens on C109 by default. Click **Add your first booth** to create a practice entry.

1. Enter `星屑工房` in **Circle name**.
2. Select **Day 1** under **Date**.
3. Use the separate **Exhibition hall** and **Booth number** fields to enter `東1` and `ケ54a`. For C109, the booth number automatically matches the hall on the map, and uppercase and lowercase letters are treated differently.
4. Click **Save and add items** to open the batch entry form.

<img src="images/batch.png" width="330" alt="Batch item entry form showing item name, quantity, price in yen, and total">

5. On the first row, enter a new book with **Quantity** `2` and **Price (yen)** `500`.
6. Press Enter or click **Add another row**, then enter a badge with **Quantity** `1` and **Price (yen)** `300`.
7. Check that **Total** shows `¥1,300`, then click **Add all to list**. If you are in a team and want to keep this entry personal, choose **Save privately** instead.

Once saved, the booth and both product lines (three items in total) appear immediately in your Day 1 shopping list.

## Remove the practice entry

When you are done practicing, open `星屑工房`, click **Edit**, scroll to the bottom, and click **Delete booth** to confirm.

Deleting a booth permanently removes the booth along with every purchase record linked to it.

## Next steps

Explore more [shopping list features](Shopping.md), set up [catalog sync](Catalog.md), or coordinate with friends using [team features](Team.md).

[Back to Home](Home.md)
