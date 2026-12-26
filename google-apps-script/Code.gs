// CMComp · 复制整个文件到队伍表格的「扩展程序 → Apps Script」，保存并刷新表格。
// 部署为 Web 应用，以自己身份执行，允许任何人访问。复制正式 Web 应用网址。
// 选择「CMComp → 初始化并查看连接信息」，粘贴网址。生成的链接仅分享给队友。
// 脚本只使用绑定表格的 ID，无需开启高级服务。更新脚本后请发布新版本。

// Each editor sees their own menu. Shared columns keep the setup language.
function language_() {
  const locale = (Session.getActiveUserLocale?.() || "zh").toLowerCase();
  if (/^zh[-_](tw|hk|mo|hant)/.test(locale)) return "tw";
  if (locale.startsWith("zh")) return "zh";
  if (locale.startsWith("ko")) return "ko";
  return locale.startsWith("ja") ? "ja" : "en";
}

function text_(zh, tw, ja, en, ko) {
  return { zh, tw, ja, en, ko }[language_()];
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("CMComp")
    .addItem(
      text_(
        "初始化并查看连接信息",
        "初始化並查看連線資訊",
        "初期設定と接続情報",
        "Set up and view connection",
        "초기 설정 및 연결 정보 보기",
      ),
      "CMCompSetup",
    )
    .addItem(
      text_(
        "更新 Web 应用网址",
        "更新 Web 應用程式網址",
        "ウェブアプリの URL を更新",
        "Update web app URL",
        "웹 앱 URL 변경",
      ),
      "CMCompUpdateUrl",
    )
    .addItem(
      text_(
        "设置我的修改署名",
        "設定我的修改署名",
        "編集者名を設定",
        "Set my editor name",
        "내 편집자 이름 설정",
      ),
      "CMCompEditor",
    )
    .addItem(
      text_(
        "刷新总表",
        "重新整理總表",
        "集計表を更新",
        "Refresh summary",
        "요약 시트 새로고침",
      ),
      "CMCompRefresh",
    )
    .addToUi();
}

function CMCompEditor() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getUserProperties();
  const response = ui.prompt(
    text_(
      "CMComp · 我的修改署名",
      "CMComp · 我的修改署名",
      "CMComp · 編集者名",
      "CMComp · Editor name",
      "CMComp · 편집자 이름",
    ),
    text_(
      "填写自己的队内昵称。当前署名为 ",
      "填寫隊內暱稱。目前署名為 ",
      "チーム内の名前を入力してください。現在の名前は ",
      "Enter your team nickname. Current name is ",
      "팀에서 사용할 닉네임을 입력하세요. 현재 이름은 ",
    ) +
      (props.getProperty("editor") ||
        text_("自动编号", "自動編號", "自動 ID", "automatic ID", "자동 ID")) +
      text_(
        "。留空恢复自动编号。",
        "。留空恢復自動編號。",
        " です。空欄にすると自動 ID に戻ります。",
        ". Leave blank to restore the automatic ID.",
        "입니다. 비워 두면 자동 ID로 돌아갑니다.",
      ),
    ui.ButtonSet.OK_CANCEL,
  );
  if (response.getSelectedButton() !== ui.Button.OK) return;
  const name = response.getResponseText().normalize("NFKC").trim();
  if (name && !validId_(name)) {
    ui.alert(
      text_(
        "请填写 1–32 字的队内昵称，可用文字、数字、下划线、点和短横线",
        "請填寫 1–32 字的隊內暱稱，可用文字、數字、底線、點和短橫線",
        "名前は文字、数字、下線、ピリオド、ハイフンの 1～32 文字で入力してください。",
        "Use 1–32 letters, numbers, underscores, dots or hyphens for your name.",
        "이름은 문자, 숫자, 밑줄, 마침표, 하이픈으로 1~32자까지 입력하세요.",
      ),
    );
    return;
  }
  props.setProperty("editor", name);
}

function editor_() {
  // Simple triggers may run without access to a Google identity. Never
  // attribute a manual change to the deployer or the owner of the tab.
  try {
    const alias = PropertiesService.getUserProperties().getProperty("editor");
    if (alias) return alias;
  } catch {}
  try {
    const id = Session.getTemporaryActiveUserKey();
    if (id)
      return (
        text_(
          "表格用户-",
          "試算表使用者-",
          "シート利用者-",
          "Sheet user-",
          "시트 사용자-",
        ) + id.slice(0, 8)
      );
  } catch {}
  return text_(
    "表格用户（身份不可用）",
    "試算表使用者（身分不明）",
    "シート利用者（不明）",
    "Unknown sheet user",
    "알 수 없는 시트 사용자",
  );
}

// Revision hashes, timestamps and the wire format do not depend on display language.
const statusLabels_ = {
  zh: ["未购买", "在排", "已购买", "其他"],
  tw: ["未購買", "在排", "已購買", "其他"],
  ja: ["未購入", "並び中", "購入済み", "その他"],
  ko: ["미구매", "대기 중", "구매 완료", "기타"],
  en: ["Pending", "In line", "Purchased", "Other"],
};
const statusIndexes_ = new Map();
for (const labels of Object.values(statusLabels_))
  labels.forEach((label, i) => statusIndexes_.set(label, i));

function statusLabel_(value, language = "zh") {
  const index = statusIndexes_.get(String(value).trim());
  return index === undefined
    ? value
    : (statusLabels_[language] || statusLabels_.zh)[index];
}

function statusDropdown_(sheet, language) {
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(statusLabels_[language] || statusLabels_.zh, true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange(2, 8, sheet.getMaxRows() - 1, 1).setDataValidation(rule);
}

// Only replace changed literal status cells. Never rewrite a formula, another
// column or the actor and timestamp while upgrading an existing sheet.
function translateStatusCells_(sheet, start, count, language) {
  if (count < 1) return;
  const range = sheet.getRange(start, 8, count, 1);
  const values = range.getValues();
  const changes = values.map(([v]) => statusLabel_(v, language));
  if (changes.every((v, i) => v === values[i][0])) return;
  const formulas = range.getFormulas();
  let batch = [];
  for (let i = 0; i <= count; i++) {
    if (i < count && !formulas[i][0] && changes[i] !== values[i][0]) {
      batch.push([changes[i]]);
    } else if (batch.length) {
      sheet
        .getRange(start + i - batch.length, 8, batch.length, 1)
        .setValues(batch);
      batch = [];
    }
  }
}

function onEdit(e) {
  if (!e || !e.range) return;
  const range = e.range;
  const first = range.getColumn();
  const last = range.getLastColumn();
  const phase = first <= 8 && last >= 8;
  const note = first <= 18 && last >= 18;
  if ((!phase && !note) || range.getLastRow() < 2) return;
  const sheet = range.getSheet();
  if (!sheet.getName().startsWith("CM·")) return;
  // A sync can move a product while this trigger waits for the script lock.
  // Capture the edited values with their identities before entering the queue.
  const start = Math.max(2, range.getRow());
  const height = Math.min(range.getLastRow(), sheet.getLastRow()) - start + 1;
  if (height <= 0) return;
  const edits = sheet
    .getRange(start, 1, height, Math.min(26, sheet.getMaxColumns()))
    .getValues();
  const editor = editor_();
  locked_(function () {
    if (
      !sheet
        .getDeveloperMetadata()
        .some(
          (m) =>
            ["cmcomp", "cmcomp:C110"].includes(m.getKey()) &&
            String(m.getValue()).startsWith("member:"),
        )
    )
      return;
    const language = sheetLanguage_();
    header_(sheet, personalHeaders, language);
    const count = sheet.getLastRow() - 1;
    if (count <= 0) return;
    const current = sheet.getRange(2, 1, count, 26).getValues();
    const identity = (row) =>
      JSON.stringify([
        row[14] && row[14] !== "@CMComp-progress" ? row[14] : row.slice(0, 4),
        row[15],
      ]);
    const positions = new Map();
    current.forEach((row, i) => {
      const id = identity(row);
      positions.set(id, positions.has(id) ? null : i + 2);
    });
    const targets = [];
    edits.forEach((row, i) => {
      const before = start + i;
      const id = identity(row);
      const same = current[before - 2] && identity(current[before - 2]) === id;
      const target = same ? before : positions.get(id);
      if (!target) return; // Deleted or ambiguous. Never stamp the replacement.
      // A progress write also changes its timestamp. If it won the lock,
      // restore only the fields edited here, leaving its other fields intact.
      const latest = current[target - 2];
      if (!same || String(latest[18]) !== String(row[18])) {
        for (const col of [8, 18]) {
          if (col < first || col > last) continue;
          const cell = sheet.getRange(target, col);
          const value = row[col - 1];
          if (value !== latest[col - 1] && !cell.getFormula())
            cell.setValues([
              [typeof value === "string" && value ? "'" + value : value],
            ]);
        }
      }
      targets.push(target);
    });
    targets.sort((a, b) => a - b);
    for (let i = 0; i < targets.length;) {
      const from = targets[i++];
      while (i < targets.length && targets[i] === targets[i - 1] + 1) i++;
      stampProgress_(
        sheet,
        from,
        targets[i - 1] - from + 1,
        language,
        phase,
        note,
        editor,
      );
    }
  });
}

function stampProgress_(sheet, start, count, language, phase, note, editor) {
  if (phase) translateStatusCells_(sheet, start, count, language);
  // A note-only edit on a product row inherits the booth's current phase.
  // Read once so editing another row cannot revive an older phase or time.
  const notesOnly = note && !phase;
  const all = notesOnly
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 26).getValues()
    : null;
  const data = all
    ? all.slice(start - 2, start - 2 + count)
    : sheet.getRange(start, 1, count, 26).getValues();
  const key = (row) =>
    String(row[14]).trim() ||
    JSON.stringify(row.slice(0, 4).map((v) => String(v).trim()));
  const latest = new Map();
  for (const row of all || []) {
    const status = String(row[7]).trim();
    if (!statusIndexes_.has(status) || row[14] === "@CMComp-progress") continue;
    const id = key(row);
    const at = Date.parse(row[18]) || 0;
    if (!latest.has(id) || latest.get(id).at < at)
      latest.set(id, { status, at });
  }
  const inherited = [];
  const times = [],
    actors = [];
  const now = Date.now();
  for (const row of data) {
    const prior = latest.get(key(row));
    const status = prior
      ? statusLabel_(prior.status, language)
      : String(row[7]).trim();
    inherited.push(prior && status !== row[7] ? [status] : null);
    if (row[0] && row[1] && row[2] && row[3] && statusIndexes_.has(status)) {
      const at = prior ? prior.at : Date.parse(row[18]) || 0;
      times.push([new Date(Math.max(now, at + 1)).toISOString()]);
      actors.push([editor]);
    } else {
      times.push([status ? row[18] : ""]);
      actors.push([status ? row[25] : ""]);
    }
  }
  function literals(column, values) {
    const formulas = sheet.getRange(start, column, count, 1).getFormulas();
    let batch = [];
    for (let i = 0; i <= count; i++) {
      if (i < count && values[i] && !formulas[i][0]) {
        const v = values[i][0];
        batch.push([typeof v === "string" && v ? "'" + v : v]);
      } else if (batch.length) {
        sheet
          .getRange(start + i - batch.length, column, batch.length, 1)
          .setValues(batch);
        batch = [];
      }
    }
  }
  if (inherited.some(Boolean)) literals(8, inherited);
  literals(26, actors);
  literals(19, times);
}

function CMCompSetup() {
  setupTeam_(false);
}

function CMCompUpdateUrl() {
  setupTeam_(true);
}

function setupTeam_(update) {
  const ui = SpreadsheetApp.getUi();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const id = book.getId();
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperties();
  // getService().getUrl() may identify a different deployment. Use the
  // published endpoint chosen by the owner. Prompts suspend script execution.
  let requested;
  if (update || saved.book !== id || !saved.url) {
    const response = ui.prompt(
      text_(
        "CMComp · Web 应用网址",
        "CMComp · Web 應用程式網址",
        "CMComp · ウェブアプリの URL",
        "CMComp · Web app URL",
        "CMComp · 웹 앱 URL",
      ),
      text_(
        "请从 Apps Script 的「部署 → 管理部署」复制本项目的 Web 应用网址，以 /exec 结尾。请勿粘贴脚本库网址。",
        "從 Apps Script「部署 → 管理部署」複製以 /exec 結尾的 Web 應用程式網址，請勿貼上程式庫網址。",
        "Apps Script の「デプロイ → デプロイを管理」から /exec で終わるウェブアプリの URL をコピーしてください。ライブラリの URL は使えません。",
        "In Apps Script, open Deploy → Manage deployments. Copy the web app URL ending in /exec. The library URL will not work.",
        "Apps Script의 배포 → 배포 관리에서 /exec로 끝나는 웹 앱 URL을 복사하세요. 라이브러리 URL은 사용할 수 없습니다.",
      ),
      ui.ButtonSet.OK_CANCEL,
    );
    if (response.getSelectedButton() !== ui.Button.OK) return;
    const match = response
      .getResponseText()
      .trim()
      .match(
        /^https:\/\/script\.google\.com\/(?:a\/[^/?#]+\/)?macros\/(?:u\/\d+\/)?s\/([\w-]+)\/exec\/?$/i,
      );
    if (!match) {
      ui.alert(
        text_(
          "未保存。请重新打开菜单，粘贴以 /exec 结尾的正式 Web 应用网址。",
          "未儲存。請重新開啟選單，貼上以 /exec 結尾的 Web 應用程式網址。",
          "保存されませんでした。メニューを開き直し、/exec で終わる URL を貼り付けてください。",
          "Nothing saved. Reopen the menu and paste the web app URL ending in /exec.",
          "저장하지 않았습니다. 메뉴를 다시 열고 /exec로 끝나는 웹 앱 URL을 붙여 넣으세요.",
        ),
      );
      return;
    }
    requested = "https://script.google.com/macros/s/" + match[1] + "/exec";
  }
  const value = locked_(function () {
    const current = props.getProperties();
    const same = current.book === id;
    const key = (same && current.key) || Utilities.getUuid().replace(/-/g, "");
    const url = (!update && same && current.url) || requested;
    const language = (same && current.language) || language_();
    configure_(book, "C109", "", group_(book, "C109"), language);
    props.setProperties({ book: id, key, url, language });
    return url + "#key=" + key;
  });
  const message = text_(
    "复制下方连接地址到 CMComp 的 Google 表格入口。地址包含队伍密钥，只分享给队友。",
    "將下方網址貼到 CMComp 的 Google 試算表入口。網址含有隊伍金鑰，僅限隊友使用。",
    "下のリンクを CMComp の Google スプレッドシート欄に貼り付けてください。チームキーを含むため、共有はチーム内に限ってください。",
    "Paste this link into Google Sheets in CMComp. It includes the team key. Share it only with your teammates.",
    "이 링크를 CMComp의 Google Sheets에 붙여 넣으세요. 팀 키가 포함되어 있으니 팀원에게만 공유하세요.",
  );
  const html = HtmlService.createHtmlOutput(
    '<div style="font:15px/1.6 system-ui;color:#173654">' +
      message +
      '<textarea style="width:100%;margin:12px 0" readonly rows="4" onclick="this.select()">' +
      value +
      "</textarea>" +
      text_(
        "点击文本框可全选",
        "點選文字框即可全選",
        "クリックするとすべて選択されます",
        "Click the field to select the entire link",
        "입력란을 클릭하면 링크 전체가 선택됩니다",
      ) +
      "</div>",
  );
  SpreadsheetApp.getUi().showModalDialog(
    html,
    text_(
      "CMComp · 队伍连接",
      "CMComp · 隊伍連線",
      "CMComp · チーム接続",
      "CMComp · Team connection",
      "CMComp · 팀 연결",
    ),
  );
}

function CMCompRefresh() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  locked_(function () {
    for (const event of ["C109", "C110"]) {
      const group = group_(book, event);
      if (group.summary || group.members.length)
        configure_(book, event, "", group);
    }
  });
}

function fail_(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000))
    fail_(
      "BUSY",
      text_(
        "队伍表格正在同步，请稍后重试",
        "隊伍試算表正在同步，請稍後重試",
        "同期中です。しばらくしてから再試行してください。",
        "Sync in progress. Try again shortly.",
        "동기화 중입니다. 잠시 후 다시 시도하세요.",
      ),
    );
  try {
    return fn();
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}

function doPost(e) {
  let result;
  try {
    const req = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties().getProperties();
    if (!props.book || !props.key)
      fail_(
        "SETUP",
        text_(
          "请队长在表格的 CMComp 菜单中初始化",
          "請隊長從試算表的 CMComp 選單初始化",
          "リーダーにシートの CMComp メニューで初期設定を依頼してください。",
          "Ask the team leader to run setup from the CMComp menu in the sheet.",
          "팀장에게 시트의 CMComp 메뉴에서 초기 설정을 진행해 달라고 요청하세요.",
        ),
      );
    if (req.key !== props.key)
      fail_(
        "AUTH",
        text_(
          "队伍密钥不正确，请核对连接地址",
          "隊伍金鑰錯誤，請確認連線網址",
          "チームキーが違います。リンクを確認してください。",
          "Incorrect team key. Check the connection link.",
          "팀 키가 올바르지 않습니다. 연결 링크를 확인하세요.",
        ),
      );
    const { action, event } = req;
    if (
      !["join", "read", "write"].includes(action) ||
      !["C109", "C110"].includes(event)
    )
      fail_(
        "INVALID",
        text_(
          "请检查操作类型和活动届次",
          "請檢查操作和活動屆次",
          "操作と開催回を確認してください。",
          "Check the action and event.",
          "요청한 작업과 행사를 확인하세요.",
        ),
      );
    const login = String(req.login || "")
      .normalize("NFKC")
      .trim();
    if (!validId_(login))
      fail_(
        "INVALID",
        text_(
          "请填写 1–32 字的成员 ID，可用文字、数字、下划线、点和短横线",
          "請填寫 1–32 字的成員 ID，可用文字、數字、底線、點和短橫線",
          "メンバー ID は文字、数字、下線、ピリオド、ハイフンの 1～32 文字で入力してください。",
          "Use 1–32 letters, numbers, underscores, dots or hyphens for your member ID.",
          "팀원 ID는 문자, 숫자, 밑줄, 마침표, 하이픈으로 1~32자까지 입력하세요.",
        ),
      );
    const book = SpreadsheetApp.openById(props.book);
    const apply = function () {
      const group =
        action === "join"
          ? configure_(book, event, login)
          : group_(book, event);
      const mine = group.members.find((m) => m.login === login);
      if (!mine || !group.summary)
        fail_(
          "SETUP",
          text_(
            "分页已移除，请重新加入队伍",
            "分頁已移除，請重新加入隊伍",
            "シートが削除されました。再度参加してください。",
            "Tab removed. Rejoin the team.",
            "시트가 삭제되었습니다. 팀에 다시 참여하세요.",
          ),
        );
      if (action === "write") write_(group, mine, req);
      return group.members.map(({ login, sheet }) => {
        const rows = rows_(sheet);
        return { login, rows, sha: revision_(rows) };
      });
    };
    const members = locked_(apply);
    result = { ok: true, id: props.book, title: book.getName(), members };
  } catch (error) {
    result = {
      ok: false,
      code: error.code || "ERROR",
      error: String(error.message || error),
    };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function validId_(id) {
  return /^[\p{L}\p{N}_.-]{1,32}$/u.test(id);
}

function group_(book, event) {
  const tag = event === "C109" ? "cmcomp" : "cmcomp:" + event;
  const suffix = event === "C109" ? "" : event;
  const group = {
    tag,
    title: "CMComp 总表" + (suffix ? " " + suffix : ""),
    prefix: "CM·" + (suffix ? suffix + "·" : ""),
    members: [],
  };
  for (const sheet of book.getSheets()) {
    const markers = sheet
      .getDeveloperMetadata()
      .filter((m) => m.getKey() === tag);
    if (!markers.length) continue;
    if (markers.length > 1)
      fail_(
        "SETUP",
        text_(
          "分页标记重复，请检查 ",
          "分頁標記重複，請檢查 ",
          "シート識別子が重複しています。確認してください → ",
          "Duplicate tab marker. Check ",
          "시트 표시가 중복되었습니다. 다음 시트를 확인하세요 · ",
        ) + sheet.getName(),
      );
    const value = markers[0].getValue() || "";
    if (value === "summary") {
      if (group.summary || sheet.getName() !== group.title)
        fail_(
          "SETUP",
          text_(
            "总表重复或改名，请检查 ",
            "總表重複或更名，請檢查 ",
            "集計表が重複または改名されました。確認してください → ",
            "Duplicate or renamed summary. Check ",
            "요약 시트가 중복되었거나 이름이 바뀌었습니다. 확인할 시트 · ",
          ) + group.title,
        );
      group.summary = sheet;
    } else if (value.startsWith("member:")) {
      const login = value.slice(7);
      if (
        !validId_(login) ||
        sheet.getName() !== group.prefix + login ||
        group.members.some((m) => m.login.toLowerCase() === login.toLowerCase())
      )
        fail_(
          "SETUP",
          text_(
            "个人分页重复或改名，请检查 ",
            "個人分頁重複或更名，請檢查 ",
            "個人シートが重複または改名されました。確認してください → ",
            "Duplicate or renamed member tab. Check ",
            "팀원 시트가 중복되었거나 이름이 바뀌었습니다. 확인할 시트 · ",
          ) +
            group.prefix +
            login,
        );
      group.members.push({ login, sheet });
    }
  }
  return group;
}

function prepare_(book, group, title, marker) {
  let sheet = book.getSheetByName(title);
  if (
    sheet &&
    (sheet.getLastRow() ||
      sheet.getDeveloperMetadata().length ||
      sheet.getName() !== title)
  )
    fail_(
      "SETUP",
      text_(
        "分页名称已占用，现有内容未修改：",
        "分頁名稱已佔用，未變更原有內容 → ",
        "同名のシートがあるため変更していません → ",
        "Tab name already used. No changes made to ",
        "이미 사용 중인 시트 이름입니다. 변경하지 않은 시트 · ",
      ) + title,
    );
  // Reuse a blank tab left by an interruption between insertion and tagging.
  if (!sheet)
    sheet =
      marker === "summary"
        ? book.insertSheet(title, 0)
        : book.insertSheet(title);
  sheet.addDeveloperMetadata(
    group.tag,
    marker,
    SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT,
  );
  sheet.setFrozenRows(1);
  sheet.setColumnWidths(4, 2, 210);
  return sheet;
}

const translatedHeaders = {
  tw: [
    "天數|展館|攤位號|社團 / 企業|品名|單價 ¥|數量|攤位進度|成員 ID|品書原文|品書圖片|社群首頁|官網|備註|攤位 ID|商品 ID|來源 ID|進度備註|進度更新時間|限購|套裝說明|已購數量|其他社群連結|攤位縮圖|雙攤第二張縮圖|進度修改人",
    "總數量|合計 ¥|攤位進度|成員 × 數量|進度備註（分頁擁有者）",
  ],
  ja: [
    "日程|ホール|スペース番号|サークル / 企業|品名|単価 ¥|数量|購入状況|メンバー ID|お品書きの投稿|お品書き画像|SNS|公式サイト|メモ|スペース ID|商品 ID|出典 ID|進捗メモ|進捗更新日時|購入制限|セット内容|購入済み数量|その他の SNS|カット|2 枠目のカット|進捗更新者",
    "合計数量|合計 ¥|購入状況|メンバー × 数量|進捗メモ（シート所有者）",
  ],
  ko: [
    "참가일|전시관|부스 번호|서클 / 기업|상품명|단가 ¥|수량|부스 상태|팀원 ID|메뉴판 원문|메뉴판 이미지|SNS 프로필|공식 사이트|메모|부스 ID|상품 ID|출처 ID|진행 메모|상태 변경 시각|구매 제한|세트 구성|구매 수량|기타 SNS 링크|부스 썸네일|두 번째 부스 썸네일|상태 변경자",
    "총수량|합계 ¥|부스 상태|팀원 × 수량|진행 메모(시트 소유자)",
  ],
  en: [
    "Day|Hall|Booth|Circle / company|Item|Unit price ¥|Quantity|Booth status|Member ID|Menu post|Menu image|Social profile|Website|Notes|Booth ID|Item ID|Source ID|Status note|Status updated|Limit|Bundle|Purchased quantity|Other profiles|Booth thumbnail|Second thumbnail|Status updated by",
    "Total quantity|Total ¥|Booth status|Member × quantity|Status note (tab owner)",
  ],
};

function sheetLanguage_() {
  return PropertiesService.getScriptProperties().getProperty("language");
}

function header_(sheet, headers, language = sheetLanguage_()) {
  const summary = headers === summaryHeaders;
  const labels = translatedHeaders[language];
  if (labels) {
    const personal = labels[0].split("|");
    headers = summary
      ? personal.slice(0, 6).concat(labels[1].split("|"))
      : personal;
  }
  const width = sheet.getMaxColumns();
  if (width < headers.length)
    sheet.insertColumnsAfter(width, headers.length - width);
  const range = sheet.getRange(1, 1, 1, headers.length);
  if (range.getValues()[0].some((v, i) => v !== headers[i])) {
    range
      .setValues([headers])
      .setFontWeight("bold")
      .setFontColor("#ffffff")
      .setBackground(summary ? "#213b59" : "#4747bd");
    if (!summary) {
      sheet.setColumnWidths(19, 1, 206);
      sheet.setColumnWidths(26, 1, 180);
      sheet.setColumnWidths(8, 1, 135);
    }
  }
}

function grow_(sheet, rows) {
  const count = sheet.getMaxRows();
  if (count >= rows) return false;
  sheet.insertRowsAfter(count, rows - count);
  return true;
}

function capacity_(group) {
  return group.members.reduce((n, m) => n + m.sheet.getMaxRows() - 1, 1);
}

function configure_(
  book,
  event,
  login,
  group = group_(book, event),
  language = sheetLanguage_(),
) {
  if (login && !group.members.some((m) => m.login === login)) {
    if (
      group.members.some((m) => m.login.toLowerCase() === login.toLowerCase())
    )
      fail_("INVALID", "成员 ID 大小写与已有分页不一致");
    const sheet = prepare_(
      book,
      group,
      group.prefix + login,
      "member:" + login,
    );
    group.members.push({ login, sheet });
  }
  if (!group.summary)
    group.summary = prepare_(book, group, group.title, "summary");
  for (const member of group.members) {
    header_(member.sheet, personalHeaders, language);
    grow_(member.sheet, 2);
  }
  header_(group.summary, summaryHeaders, language);
  grow_(group.summary, Math.max(2, capacity_(group)));
  const sources = group.members.map((m) => ({
    title: m.sheet.getName(),
    id: m.login,
  }));
  const formula = summaryFormula(
    sources,
    localeSeparator(book.getSpreadsheetLocale()),
    language,
  );
  const cell = group.summary.getRange(2, 1);
  const changed = cell.getFormula() !== formula;
  if (changed || !login) {
    for (const { sheet } of group.members) {
      translateStatusCells_(sheet, 2, sheet.getLastRow() - 1, language);
      statusDropdown_(sheet, language);
    }
    if (changed) cell.setFormula(formula);
  }
  return group;
}

function rows_(sheet) {
  const count = sheet.getLastRow() - 1;
  if (count < 1) return [];
  const rows = sheet
    .getRange(
      2,
      1,
      count,
      Math.min(personalHeaders.length, sheet.getMaxColumns()),
    )
    .getValues();
  while (rows.length && rows[rows.length - 1].every((v) => v === ""))
    rows.pop();
  for (const row of rows) row[7] = statusLabel_(row[7]);
  return rows;
}

function revision_(rows) {
  const hash = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify(rows),
    Utilities.Charset.UTF_8,
  );
  return Utilities.base64EncodeWebSafe(hash);
}

function validItem_(row) {
  const valid = (v, min, max = Number.MAX_SAFE_INTEGER) =>
    v === "" ||
    (String(v).trim() && Number.isSafeInteger(+v) && +v >= min && +v <= max);
  if (row[4] === "") return [5, 6, 15, 19, 20, 21].every((i) => row[i] === "");
  return (
    String(row[4]).trim() &&
    valid(row[5], 0) &&
    valid(row[6], 1) &&
    valid(row[19], 1) &&
    valid(row[21], 0, row[6] === "" ? 1 : +row[6])
  );
}
function write_(group, mine, req) {
  const { rows, event, expected } = req;
  // Accept older clients only when the missing column cannot erase attribution.
  if (Array.isArray(rows))
    for (const row of rows) {
      if (Array.isArray(row) && row.length === 25) row.push("");
    }
  const width = personalHeaders.length;
  if (
    !Array.isArray(rows) ||
    !rows.every(
      (row) =>
        Array.isArray(row) &&
        row.length === width &&
        row.every((v) => typeof v === "string" || typeof v === "number") &&
        Number.isInteger(row[0]) &&
        row[0] >= 1 &&
        row[0] <= (event === "C109" ? 3 : 2) &&
        [1, 2, 3].every((i) => String(row[i]).trim()) &&
        validItem_(row) &&
        row[8] === mine.login,
    )
  )
    fail_(
      "INVALID",
      text_(
        "请核对天数、展馆、摊位号、名称及所属成员",
        "請確認天數、展館、攤位號、名稱與成員",
        "日程、ホール、スペース番号、名称、メンバーを確認してください。",
        "Check the day, hall, booth number, name and member.",
        "참가일, 전시관, 부스 번호, 이름, 팀원을 확인하세요.",
      ),
    );
  for (const row of rows) row[7] = statusLabel_(row[7]);
  const sheet = mine.sheet;
  const old = rows_(sheet);
  if (sheet.getMaxColumns() < width) header_(sheet, personalHeaders);
  const count = sheet.getLastRow() - 1;
  if (
    count > 0 &&
    sheet
      .getRange(2, 1, count, width)
      .getFormulas()
      .some((row) => row.some(Boolean))
  )
    fail_(
      "CONFLICT",
      text_(
        "个人分页包含公式，请核对后重试",
        "個人分頁含公式，請確認後重試",
        "個人シートの数式を確認して再試行してください。",
        "Check the formulas on your tab and retry.",
        "내 시트의 수식을 확인하고 다시 시도하세요.",
      ),
    );
  if (JSON.stringify(old) === JSON.stringify(rows)) return;
  function changed() {
    fail_(
      "CONFLICT",
      text_(
        "个人分页已更新，请拉取后核对",
        "個人分頁已更新，請同步後確認",
        "個人シートが更新されました。同期して確認してください。",
        "Your tab has changed. Sync and review it.",
        "내 시트가 변경되었습니다. 동기화 후 확인하세요.",
      ),
    );
  }
  if (
    expected !== revision_(old) ||
    old.some(
      (row) =>
        !String(row[4]).trim() &&
        [5, 6, 15, 19, 20, 21].some((i) => String(row[i] ?? "").trim()),
    )
  )
    changed();
  if (req.progressVersions) {
    for (const other of group.members) {
      if (
        other !== mine &&
        (Object.prototype.hasOwnProperty.call(req.progressVersions, other.login)
          ? req.progressVersions[other.login]
          : revision_([])) !== revision_(rows_(other.sheet))
      )
        fail_(
          "CONFLICT",
          text_(
            "队伍数据已变更，已拉取最新版本，请核对后重试",
            "隊伍資料已變更，請確認最新版本後重試",
            "チームのデータが変わりました。最新の内容を確認して再試行してください。",
            "Team data changed. Review the latest version and retry.",
            "팀 데이터가 변경되었습니다. 최신 내용을 확인하고 다시 시도하세요.",
          ),
        );
    }
  }
  const manual = new Map(
    old
      .filter((row) => row[18] && row[25])
      .map((row) => [
        JSON.stringify([row[0], row[1], row[2], row[14], row[18]]),
        row,
      ]),
  );
  for (const row of rows) {
    const prior = manual.get(
      JSON.stringify([row[0], row[1], row[2], row[14], row[18]]),
    );
    if (prior && row[7] === prior[7] && row[17] === prior[17])
      row[25] = prior[25];
  }
  const language = sheetLanguage_();
  if (grow_(sheet, rows.length + 1)) {
    grow_(group.summary, capacity_(group));
    statusDropdown_(sheet, language);
  }
  // Group adjacent changed cells into rectangles. In particular, a purchase
  // update must never rewrite H, N, R, S or Z from an earlier snapshot.
  const patches = [];
  const empty = Array(width).fill("");
  let previous = new Map();
  for (let i = 0; i < Math.max(rows.length, old.length); i++) {
    const before = old[i] || empty;
    const after = rows[i] || empty;
    const current = new Map();
    for (let col = 0; col < width;) {
      if (after[col] === (before[col] ?? "")) {
        col++;
        continue;
      }
      const start = col;
      const values = [];
      do {
        const v = col === 7 ? statusLabel_(after[col], language) : after[col];
        values.push(typeof v === "string" && v ? "'" + v : v);
        col++;
      } while (col < width && after[col] !== (before[col] ?? ""));
      const key = start + ":" + col;
      let patch = previous.get(key);
      if (!patch) {
        patch = { row: i + 2, column: start + 1, values: [] };
        patches.push(patch);
      }
      patch.values.push(values);
      current.set(key, patch);
    }
    previous = current;
  }
  // Locks serialize scripts only. Reject user edits made during validation,
  // including edits on rows which are about to move or disappear.
  SpreadsheetApp.flush();
  if (revision_(rows_(sheet)) !== expected) changed();
  for (const { row, column, values } of patches)
    sheet
      .getRange(row, column, values.length, values[0].length)
      .setValues(values);
}

// Kept in sync with src/sheetsMacro.js by test/gas-backend.test.mjs.
const personalHeaders = [
  "天数",
  "展馆",
  "摊位号",
  "社团 / 企业",
  "品名",
  "单价 ¥",
  "数量",
  "摊位进度",
  "成员 ID",
  "品书原帖",
  "品书图片",
  "社交主页",
  "官网",
  "备注",
  "摊位 ID",
  "物品 ID",
  "来源 ID",
  "进度备注",
  "进度更新时间",
  "限购",
  "套装说明",
  "已购数量",
  "其他社交链接",
  "摊位缩略图",
  "双摊第二张缩略图",
  "进度修改人",
];
const summaryHeaders = [
  "天数",
  "展馆",
  "摊位号",
  "社团 / 企业",
  "品名",
  "单价 ¥",
  "合计数量",
  "合计 ¥",
  "摊位进度",
  "成员 × 数量",
  "进度备注（分页归属）",
];

function summaryFormula(members, separator = ",", language = "zh") {
  const labels = {
    zh: ["未购买", "在排", "已购买", "其他", "完售："],
    tw: ["未購買", "在排", "已購買", "其他", "完售："],
    ja: ["未購入", "並び中", "購入済み", "その他", "完売："],
    ko: ["미구매", "대기 중", "구매 완료", "기타", "품절: "],
    en: ["Pending", "In line", "Purchased", "Other", "Sold out: "],
  };
  const [pending, queued, bought, other, sold] = labels[language] || labels.zh;
  const aliases = Object.values(labels).flatMap((words) =>
    words
      .slice(0, 4)
      .flatMap((word, i) =>
        word === labels.zh[i]
          ? []
          : ['"' + word + '"', '"' + labels.zh[i] + '"'],
      ),
  );
  const sources = members.map(({ title, id, oldGrid, noTime, noBundle }) => {
    const ref = "'" + title.replaceAll("'", "''") + "'!";
    // Other members may not have reconnected to expand their old A:Q grid.
    const notes = oldGrid
      ? "ARRAYFORMULA(IF(" + ref + 'A2:A<>"","",""))'
      : ref + "R2:R";
    const time =
      noTime || oldGrid
        ? "ARRAYFORMULA(IF(" + ref + 'A2:A<>"","",""))'
        : ref + "S2:S";
    const bundle =
      noBundle || noTime || oldGrid
        ? "ARRAYFORMULA(IF(" + ref + 'A2:A<>"","",""))'
        : ref + "U2:U";
    return `HSTACK(${ref}A2:H,ARRAYFORMULA(IF(${ref}A2:A<>"","${id}","")),${ref}O2:O,${notes},${time},${bundle})`;
  });
  if (!sources.length) return '=""';
  const source =
    sources.length === 1 ? sources[0] : "VSTACK(" + sources.join(",") + ")";
  // Exact keys distinguish different items even when the names differ only
  // in case, and treat * and ? literally. A blank item denotes a booth only.
  const formula = `=IFNA(LET(
    incoming,${source},
    listed,FILTER(incoming,INDEX(incoming,0,1)<>""),
    colText,LAMBDA(pos,ARRAYFORMULA(TRIM(INDEX(listed,0,pos)&""))),
    hasItem,ARRAYFORMULA(LEN(colText(5))>0),
    entries,FILTER(listed,hasItem),
    compact,LAMBDA(col,ARRAYFORMULA(REGEXREPLACE(SUBSTITUTE(col,"東","东"),"[ 「」『』‐ー–—−·・-]",""))),
    boothKeys,ARRAYFORMULA(colText(1)&CHAR(29)&compact(colText(2))&CHAR(29)&compact(colText(3))),
    itemKeys,FILTER(boothKeys,hasItem),
    phases,MAP(colText(8),LAMBDA(phase,SWITCH(phase,${aliases.join(",")},phase))),
    current,ARRAYFORMULA(REGEXMATCH(phases,"^(未购买|在排|已购买|其他)$")),
    missing,ARRAYFORMULA(REGEXMATCH(phases,"^(缺货|完售|soldout)$")),
    purchased,ARRAYFORMULA(REGEXMATCH(phases,"^(已购|bought)$")),
    claimed,ARRAYFORMULA(REGEXMATCH(phases,"^(已认领|claimed)$")),
    sameBooth,LAMBDA(booth,ARRAYFORMULA(EXACT(boothKeys,booth))),
    lastEdit,LAMBDA(matching,IFNA(INDEX(SORT(FILTER(HSTACK(SEQUENCE(ROWS(listed)),colText(12),ARRAYFORMULA(phases<>"未购买"),colText(9)),matching,current),2,FALSE,3,FALSE,4,FALSE),1,1),0)),
    statuses,MAP(itemKeys,LAMBDA(booth,LET(
      matching,sameBooth(booth),
      position,lastEdit(matching),
      latest,IF(position>0,INDEX(phases,position),""),
      IF(latest<>"",SWITCH(latest,"未购买","${pending}","在排","${queued}","已购买","${bought}","${other}"),IFS(
        OR(FILTER(missing,matching,hasItem)),"${other}",
        AND(FILTER(purchased,matching,hasItem)),"${bought}",
        OR(FILTER(claimed,matching,hasItem)),"${queued}",
        TRUE,"${pending}"))
    ))),
    progressNotes,MAP(itemKeys,LAMBDA(booth,LET(
      matching,sameBooth(booth),
      position,lastEdit(matching),
      explicitNote,IF(position>0,INDEX(colText(11),position),""),
      IF(OR(explicitNote<>"",OR(FILTER(current,matching))),explicitNote,
        IFNA("${sold}"&TEXTJOIN("、",TRUE,FILTER(colText(5),matching,missing,hasItem)),""))
    ))),
    editors,MAP(itemKeys,LAMBDA(booth,LET(pos,lastEdit(sameBooth(booth)),IF(pos>0,INDEX(colText(9),pos),"")))),
    cleaned,LAMBDA(pos,ARRAYFORMULA(REGEXREPLACE(INDEX(entries,0,pos)&"","^\\s+|\\s+$",""))),
    prices,ARRAYFORMULA(IF(cleaned(6)="",0,IFERROR(VALUE(cleaned(6)),0))),
    amounts,ARRAYFORMULA(IF(cleaned(7)="",1,IFERROR(VALUE(cleaned(7)),0))),
    people,INDEX(entries,0,9),
    fields,HSTACK(cleaned(1),cleaned(2),cleaned(3),cleaned(5),prices,statuses,cleaned(13)),
    distinctRows,UNIQUE(fields),
    allKeys,BYROW(fields,LAMBDA(oneRow,TEXTJOIN(CHAR(29),FALSE,oneRow))),
    uniqueKeys,BYROW(distinctRows,LAMBDA(oneRow,TEXTJOIN(CHAR(29),FALSE,oneRow))),
    sameGroup,LAMBDA(keyText,ARRAYFORMULA(EXACT(allKeys,keyText))),
    names,MAP(uniqueKeys,LAMBDA(keyText,TEXTJOIN("、",TRUE,UNIQUE(FILTER(cleaned(4),sameGroup(keyText)))))),
    counts,MAP(uniqueKeys,LAMBDA(keyText,SUM(FILTER(amounts,sameGroup(keyText))))),
    allocation,MAP(uniqueKeys,LAMBDA(keyText,LET(
      owners,FILTER(people,sameGroup(keyText)),
      units,FILTER(amounts,sameGroup(keyText)),
      TEXTJOIN("、",TRUE,MAP(UNIQUE(owners),LAMBDA(person,person&" × "&SUM(FILTER(units,owners=person)))))
    ))),
    comments,MAP(uniqueKeys,LAMBDA(keyText,IFNA(TEXTJOIN("、",TRUE,UNIQUE(
      FILTER(ARRAYFORMULA(editors&"："&progressNotes),sameGroup(keyText),progressNotes<>""))),""))),
    unitPrices,INDEX(distinctRows,0,5),
    bundles,INDEX(distinctRows,0,7),
    productNames,ARRAYFORMULA(INDEX(distinctRows,0,4)&IF(bundles="","","【"&bundles&"】")),
    SORT(HSTACK(INDEX(distinctRows,0,1),INDEX(distinctRows,0,2),INDEX(distinctRows,0,3),names,
      productNames,unitPrices,counts,ARRAYFORMULA(unitPrices*counts),
      INDEX(distinctRows,0,6),allocation,comments),1,TRUE,2,TRUE,3,TRUE,5,TRUE)
  ),"")`.replace(/\n\s*/g, "");
  return separator === ";" ? formula.replaceAll(",", ";") : formula;
}

function localeSeparator(locale) {
  return new Intl.NumberFormat(locale.replaceAll("_", "-"))
    .format(1.1)
    .includes(",")
    ? ";"
    : ",";
}
