import test from "node:test";
import assert from "node:assert/strict";
import { editFavorite } from "../agent/favorite.mjs";

const target = { name: "测试", day: 3, space: "ア16" };
const active = {
  webId: "123",
  color: 9,
  circleNote: "保留原备注",
  marked: true,
};

const html = `<!doctype html><meta charset="utf-8">
<div data-webcatalog-wcid="123"><button class="menu-favorite"></button>
<button class="circle-favorite-menu-button">▽</button><div>3日目 東「ア」16ab</div><div>测试</div></div>
<div hidden class="menu-favorite-card-root">
 <div id="icons"></div>
 <textarea></textarea><button id="more">18色</button><button id="done">閉じる</button>
</div>
<script>
 const panel=document.querySelector(".menu-favorite-card-root");
 const heart=document.querySelector(".menu-favorite");
 const memo=document.querySelector("textarea");
 let data=JSON.parse(localStorage.fav || '{"color":9,"circleNote":"保留原备注"}');
 function refresh(){
   heart.className="menu-favorite "+(data.color ? "text-favorite"+data.color : "text-neutralBase");
   memo.hidden=!data.color;
   memo.value=data.circleNote;
 }
 function update() {
   localStorage.writes=Number(localStorage.writes||0)+1;
   if (!localStorage.reject) localStorage.fav=JSON.stringify(data);
   refresh();
 }
 refresh();
 document.querySelector(".circle-favorite-menu-button").onclick=()=>{panel.hidden=false};
 document.querySelector("#done").onclick=()=>{panel.hidden=true};
 document.querySelector("#more").onclick=()=>document.querySelectorAll("i").forEach(i=>i.hidden=false);
 memo.onblur=()=>{data.circleNote=memo.value;update()};
 for(let i=1;i<=18;i++){
   const icon=document.createElement("i");icon.className="favorite-color-icon text-favorite"+i;
   icon.innerText=String(i)+" ♥ ";icon.hidden=i>9;
   icon.onclick=async()=>{
     data.color=data.color===i?0:i;
     if(!data.color)data.circleNote="";
     if(localStorage.slow){
       refresh();
       fetch("/telemetry",{method:"POST"});
       await fetch("/favorite/color",{method:"POST"});
     }
     update();
   };
   document.querySelector("#icons").append(icon);
 }
</script>`;

test("official favorite actions using an offline simulated WebCatalog", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  for (const channel of [undefined, "chrome", "msedge"]) {
    if (!chromium) break;
    try {
      browser = await chromium.launch({ channel, headless: true });
      break;
    } catch {}
  }
  if (!browser) return t.skip("No local Chromium for DOM component test");
  t.after(() => browser.close());
  const context = await browser.newContext({ offline: true });
  // This routed fixture has no network access and never uses a user profile.
  await context.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  await context.route("**/favorite/color", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 850));
    await route.fulfill({ json: { ok: true } });
  });
  const page = await context.newPage();
  await page.goto("https://webcatalog.circle.ms/circle/list");
  const patch = (v) => editFavorite(context, { ...target, ...v });
  const writes = () => page.evaluate(() => Number(localStorage.writes || 0));
  const original = await patch({ inspect: true, color: 2 });
  assert.deepEqual(original, active);
  assert.deepEqual(await patch({ color: 9 }), active);
  assert.equal(await writes(), 0);
  await assert.rejects(
    patch({ space: "ア16b", marked: false }),
    /未在官网确认/,
  );
  await assert.rejects(patch({ webId: "456", marked: false }), /未在官网确认/);
  await assert.rejects(patch({ color: 19 }), /收藏色/);
  assert.equal(await writes(), 0);
  assert.deepEqual(await patch({ circleNote: "更新\n备注" }), {
    ...active,
    circleNote: "更新\n备注",
  });
  assert.equal(await writes(), 1);
  assert.deepEqual(await patch({ color: 18 }), {
    ...active,
    color: 18,
    circleNote: "更新\n备注",
  });
  assert.deepEqual(await patch({ marked: false }), {
    webId: "123",
    marked: false,
    color: 0,
    circleNote: "",
  });
  await page.evaluate(() => (localStorage.slow = "1"));
  assert.deepEqual(await patch({ marked: true, circleNote: "新的备注" }), {
    ...active,
    color: 1,
    circleNote: "新的备注",
  });
  // Restore the exact original color and note, then verify in a fresh page.
  assert.deepEqual(await patch(original), original);
  await page.reload();
  assert.deepEqual(await patch({ webId: original.webId, inspect: true }), original);
  await page.evaluate(() => {
    delete localStorage.slow;
    localStorage.reject = "1";
  });
  await assert.rejects(patch({ color: 4 }), /回读结果/);
  assert.equal(context.pages().length, 1);
  await assert.rejects(
    editFavorite(context, { ...target, color: 1 }, AbortSignal.abort()),
    { name: "AbortError" },
  );
});
