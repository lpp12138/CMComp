const params = new URLSearchParams(location.hash.slice(1));
const labels = {
  "zh-CN": [
    "允许此窗口访问已登录的 Circle.ms 目录、修改收藏和读取 X 帖子？关闭此窗口后断开。",
    "取消",
    "允许连接",
  ],
  "zh-TW": [
    "允許此視窗存取已登入的 Circle.ms 目錄、修改收藏和讀取 X 貼文？關閉此視窗後中斷連線。",
    "取消",
    "允許連線",
  ],
  ja: [
    "このウィンドウでログイン済みの Circle.ms のカタログ閲覧、お気に入りの変更、X の投稿の読み取りを許可しますか？ウィンドウを閉じると接続は切れます。",
    "キャンセル",
    "許可",
  ],
  en: [
    "Allow this app window to use your signed-in Circle.ms catalog, edit favorites and read X posts until the app window closes?",
    "Cancel",
    "Allow",
  ],
};
const language = params.get("language");
document.documentElement.lang = language;
document.querySelector("strong").textContent = params.get("origin");
const cancel = document.querySelector("#cancel");
const allow = document.querySelector("#allow");
[
  document.querySelector("p").textContent,
  cancel.textContent,
  allow.textContent,
] = labels[language] || labels.en;
cancel.onclick = () => window.close();
allow.onclick = () =>
  chrome.runtime.sendMessage({ action: "allow" }).catch(() => {});
