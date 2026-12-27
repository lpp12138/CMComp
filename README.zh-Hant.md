# CMComp · Comic Market 逛展助手

[English](README.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [日本語](README.ja.md) · [한국어](README.ko.md)

從 X 和 Bluesky 找到社團的品書，讓 AI 看圖列出商品與價格，再和朋友分頭採買。出發前，可以把攤位地圖和購買清單一起印出來，或在手機上存一份能搜尋的互動式地圖。

[**開啟網頁版**](https://lpp12138.github.io/CMComp/)　·　[下載安裝檔](https://github.com/lpp12138/CMComp/releases/latest)　·　[新手圖解](docs/wiki/zh-Hant/Getting-Started.md)　·　[Wiki](https://github.com/lpp12138/CMComp/wiki/Home-zh-Hant) · [MCP 連線指南](docs/wiki/zh-Hant/MCP.md)

| 想做什麼 | 從這裡開始 |
| --- | --- |
| [找品書](#找品書) | 從 Circle.ms 收藏中篩出還缺品書的攤位，集中查找 |
| [串接 AI](#串接-ai) | 用內建助手讀品書、算預算，或透過 MCP 連接 Codex |
| [和朋友組隊](#和朋友組隊) | 分享邀請連結、彙整每個人的需求，查看誰在排隊 |
| [匯出地圖和清單](#匯出地圖和清單) | 列印 A4、儲存圖片、搜尋互動式地圖，或用 CSV 對帳 |

**第一次用？** 網頁版就能手動建立清單、加入隊伍，不必登入 Circle.ms 或設定 AI。預設活動為 **C109**，記得先選參展日。

## 找品書

社團圖方便認攤，**品書**則列出新刊、周邊商品和價格。收藏很多時，可以只查還缺品書的攤位。

1. **選攤位**　在「品書庫」點「從 Circle 更新」同步收藏。也可以手動新增攤位，填入社團的 X 或 Bluesky 個人檔案網址。
2. **批次找圖**　點「從社交媒體尋找品書」，勾選「僅星標」和「僅缺少品書」，再點「僅預覽」。開啟候選貼文，核對屆次、攤位號和圖片。
3. **邊看邊記**　切換到「連續瀏覽」，用 ← / → 換攤，按 M 標為已讀。看到想買的就點「新增物品」，一次記下多款商品。下次勾選「只看未讀」就能接著看。

<p align="center">
  <img src="docs/images/zh-Hant/menus.png" width="520" alt="品書搜尋視窗已連接模型，只查加上星標且缺少品書的攤位，可先預覽再補齊">
</p>

不接模型也能預覽 Bluesky 公開貼文。查詢 X 需要登入，靜態網頁版還要連接瀏覽器擴充套件。要在手機上同步 Circle.ms 收藏，請用獨立 App，iPhone 版需自行簽署。[選擇適合的版本](docs/wiki/zh-Hant/Getting-Started.md) · [連結帳號與查找品書](docs/wiki/zh-Hant/Catalog.md)

## 串接 AI

**內建品書助手**　在「本地設定 → 模型」填入服務商提供的介面地址和 API Key，點「取得模型清單」選擇模型，或直接填入模型 ID。點「測試模型連線」，再點「儲存並開啟品書助手」。圖中的網址和模型 ID 僅供示範。

<p align="center">
  <img src="docs/images/zh-Hant/model.png" width="600" alt="模型介面設定，網址和模型 ID 為範例，API Key 留白">
</p>

| 可以直接問 | 需要先準備什麼 |
| --- | --- |
| 讀取第一張星標品書，列出商品和價格。 | 選擇能讀圖的模型，核對預覽後確認傳送圖片 |
| 按社團整理我還沒買的商品，算算還要帶多少日圓。 | 在清單中填好單價、數量和已購數量 |
| 在 Circle 搜尋第二天的《蔚藍檔案》社團。 | 在個人版連接 Circle.ms 官網目錄 |

模型還能幫你**批次核對原始貼文**。回到「從社交媒體尋找品書」，預覽後點「補齊已核實項」。若介面支援網路搜尋，還可依社團名稱查找。遇到同名社團，請核對帳號和攤位。

連線測試只驗證一般對話。要查詢清單，介面必須相容於 Chat Completions 並支援工具呼叫。問題和查詢結果會傳送給你選用的模型服務。[品書助手設定與範例](docs/wiki/zh-Hant/Assistant.md)

**外部 AI 用戶端**　在本機完整版開啟「本地設定 → 服務連線 → MCP 工具連線」，啟用連線並複製設定，保持目前視窗開啟。預設為唯讀。[連接 Codex 等 MCP 用戶端](docs/agent.md)

## 和朋友組隊

- **隊長**　在「我的隊伍 → Google 表格 → Apps Script」依照[隊長圖解](docs/wiki/zh-Hant/Apps-Script.md)建立隊伍，傳送邀請連結。每人一個分頁，總表會自動彙整。
- **隊員**　開啟邀請連結，填入隊內不重複的暱稱，不需要 Google 帳號。在「品書庫」點「加入隊伍列表」會分享**你在該攤的所有需求**。只想請人代買一件，就直接在「隊伍列表」新增那一件。
- **到現場**　開始排隊時點「在排」，讓隊友知道誰在排隊。只買到一部分就[逐項記錄已購數量](docs/wiki/zh-Hant/Shopping.md)，買齊後更新數量，再點「已購買」。[查看其他組隊方式](docs/wiki/zh-Hant/Team.md)

<p align="center">
  <img src="docs/wiki/zh-Hant/images/gas-team.png" width="460" alt="組隊服務入口，可建立或加入隊伍，也可選擇 Google 表格或 GitHub 加密表格">
</p>

## 匯出地圖和清單

開啟 **「攤位地圖 → 列印地圖」**，把地圖頁和購買清單排在一起。購買表可選純文字或圖文版，還能加上文字方塊，寫下集合時間和地點。

<p align="center">
  <img src="docs/images/zh-Hant/export.png" width="900" alt="列印地圖介面，預覽東 1 至 3 館底圖，右上角已選擇互動式 HTML 格式">
</p>

| 用途 | 選擇 | 匯出內容 |
| --- | --- | --- |
| 帶紙本地圖入場 | 列印 / A4 PDF | 目前頁面或整套地圖和購買表 |
| 把地圖傳到群組 | PNG | 單頁圖片，多頁自動打包成 ZIP |
| 在手機上查攤位 | 互動式 HTML | 可縮放、可搜尋攤位或物品的檔案 |
| 和隊友對帳 | 購買清單 → 匯出篩選清單 CSV | 篩選後的明細，包含需求人、單價、已購數量、待購數量和已購金額 |

**換機或從網頁版改用 App** 時，請另存個人備份。各版本的個人資料庫分開儲存。在「Circle.ms → 備份或遷移個人資料 → 匯出個人備份」依屆次分別匯出 JSON，不必登入。備份包含個人清單、備註和本機圖片，不含模型金鑰和隊伍身分。[還原備份與離線檢查](docs/wiki/zh-Hant/Offline.md)

---

[常見問題](docs/wiki/zh-Hant/Troubleshooting.md) · [開發與部署](docs/maintenance.md) · [MIT 授權條款](LICENSE)

CMComp 是非官方專案。[場館資料](docs/venue.md)、[企業目錄](docs/corporate.md)和社團圖片等內容的權利歸各權利人所有。
