# CMComp · Comic Market 採購夥伴

[简体中文](README.zh-CN.md) · [English](README.md) · [日本語](README.ja.md) · **繁體中文** · [한국어](README.ko.md)

在同一個介面整理攤位、蒐集品書、與隊友同步代購，並匯出離線地圖與購買清單。

[開啟網頁版](https://lpp12138.github.io/CMComp/) · [取得應用程式](https://github.com/lpp12138/CMComp/releases/latest) · [使用指南](docs/wiki/zh-Hant/Home.md) · [MCP 連線指南](docs/wiki/zh-Hant/MCP.md)

**首次獨自使用** 不需要登入帳號，也不用設定 AI 或 Circle.ms。點選**新增第一個攤位**，輸入 **星屑工房** 與 **C109 · Day 1 · 東1 · ケ54a**，再點**儲存並新增物品**，加入 2 本新刊（每本 ¥500）與 1 個徽章（¥300），畫面會立即算出合計 ¥1,300。詳情請看[快速上手](docs/wiki/zh-Hant/Getting-Started.md)。

**透過邀請連結加入** 開啟隊長提供的隊伍邀請連結，輸入不重複的**隊內暱稱**並切換到同一天，即可檢視隊伍清單，同樣免登入免設定 AI。詳情請看[隊伍協作](docs/wiki/zh-Hant/Team.md)。

## 蒐集與瀏覽品書

- 品書是創作者發布的商品價格圖，請勿與目錄裡的社團圖混淆。
- 進入**品書庫**後點選**從社交媒體尋找品書**，可搭配已登入的 X 帳號與 Bluesky 公開貼文搜尋，先用**僅預覽**核對原文再儲存。
- 開啟**連續瀏覽**，用方向鍵搭配 M 鍵標記已看，快速瀏覽所有關注攤位，詳情請看[目錄與品書](docs/wiki/zh-Hant/Catalog.md)。

<img src="docs/images/zh-Hant/menus.png" width="520" alt="從社交媒體尋找、預覽並連續瀏覽攤位品書的畫面">

## 選用 AI 品書助手

**本地設定 → 模型** · 介面地址 / API Key / 模型名稱

- 設定模型後可直接提問，例如查詢星屑工房的新刊價格，工具會檢索本機清單與公開頁面。
- 傳送品書原圖或修改資料前都會先詢問，切勿外洩 API 金鑰。點選**測試模型連線**即可驗證，完整本機 MCP 預設為唯讀模式，詳情請看[品書助手](docs/wiki/zh-Hant/Assistant.md)與[代理說明](docs/agent.md)。

<img src="docs/images/zh-Hant/model.png" width="600" alt="模型介面設定與測試模型連線成功的畫面">

## 隊伍分工與現場採購

- 隊長可依照[Apps Script 教學](docs/wiki/zh-Hant/Apps-Script.md)建立隊伍並分享連結。
- 選擇**儲存並分享給隊伍**會同步你在該攤位的全部購買需求，包含新刊與徽章，避免漏買。
- 現場排隊時可記錄已買或部分購得，例如順利買到 2 本新刊但徽章完售，詳情請看[現場採購](docs/wiki/zh-Hant/Shopping.md)。

<img src="docs/wiki/zh-Hant/images/gas-team.png" width="460" alt="隊伍共享攤位購買需求與現場進度畫面">

## 列印地圖與離線準備

**攤位地圖 → 列印地圖** · **購買清單 → 匯出篩選清單 CSV**

- 出發前請在安裝版中[連線至 Circle.ms](docs/wiki/zh-Hant/Catalog.md)，開啟 **本地設定 → 快取 → 預先快取社團資料**，將 C109 社團資料預先存到本機。
- 從地圖開啟列印檢視，依需求匯出適合列印的 PDF、PNG 圖片、可離線點選標記的**互動式 HTML**，以及篩選後的 CSV。
- 網頁版需要網路才能開啟，出發前請先匯出離線檔案，並在另一臺裝置留存備份，詳情請看[離線與備份](docs/wiki/zh-Hant/Offline.md)。

<img src="docs/images/zh-Hant/export.png" width="900" alt="列印地圖與多種匯出格式的設定畫面">

---

遇到問題請參考[疑難排解](docs/wiki/zh-Hant/Troubleshooting.md)或[開發說明](docs/maintenance.md)。本專案為非官方工具，程式碼採 [MIT 授權](LICENSE)，場地地圖與企業資訊等第三方權益歸[會場方](docs/venue.md)與[相關權利人](docs/corporate.md)所有。
