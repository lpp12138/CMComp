import React, { useState } from "react";
import { ChevronLeft, Pencil, Trash2 } from "lucide-react";
import { maxNotes, maxNoteLength } from "./chatMemory.js";
import { tr } from "./i18n.js";

export function ChatMemory({ data, hasChat, update, storeNote, back, notice }) {
  const [edit, setEdit] = useState(null);
  const [value, setValue] = useState("");
  function reset() {
    setEdit(null);
    setValue("");
  }
  const save = () => {
    if (storeNote(value, edit)) reset();
  };
  return (
    <section className="ac-memory" aria-label={tr("本地记忆")}>
      <div className="ac-memory-title">
        <button type="button" onClick={back}>
          <ChevronLeft />
          {tr("返回对话")}
        </button>
        <strong>
          {tr("本地记忆")} · {data.notes.length}/{maxNotes}
        </strong>
      </div>
      <small>
        {tr(
          "仅保存在本机，按届次、清单、成员和模型服务地址隔离。启用后，记忆会随提问发送给模型。请勿保存密码或密钥。",
        )}
      </small>
      <label className="check">
        <input
          type="checkbox"
          checked={data.enabled}
          onChange={(e) => update({ enabled: e.target.checked })}
        />
        {tr("使用已保存的记忆")}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={data.resume}
          onChange={(e) => update({ resume: e.target.checked })}
        />
        {tr("恢复上次对话")}
      </label>
      <small>
        {tr(
          "开启后保存最近 12 条对话文字，继续提问时会发给模型。关闭会删除已保存的对话。",
        )}
      </small>
      <small>
        {tr("修改、删除或停用记忆会重置对话上下文，保留输入框草稿。")}
      </small>
      <textarea
        aria-label={tr("记忆内容")}
        rows={3}
        placeholder={tr("例如：我喜欢原创画集，优先推荐东馆。")}
        maxLength={maxNoteLength}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <div className="ac-memory-title">
        <small>
          {value.length}/{maxNoteLength}
        </small>
        {edit !== null && (
          <button type="button" onClick={reset}>
            {tr("取消")}
          </button>
        )}
        <button
          className="primary"
          type="button"
          disabled={!value.trim()}
          onClick={save}
        >
          {tr(edit === null ? "添加记忆" : "保存修改")}
        </button>
      </div>
      {notice && <small role="status">{tr(notice)}</small>}
      {data.notes.map((note) => (
        <div key={note} className="ac-memory-row">
          <span>{note}</span>
          <button
            type="button"
            aria-label={tr("编辑记忆") + " · " + note}
            onClick={() => {
              setValue(note);
              setEdit(note);
            }}
          >
            <Pencil />
          </button>
          <button
            type="button"
            aria-label={tr("删除记忆") + " · " + note}
            onClick={() => {
              if (
                hasChat &&
                !confirm(
                  tr("删除这条记忆将同时清空当前和已保存的对话。继续删除？"),
                )
              )
                return;
              if (update({ notes: data.notes.filter((n) => n !== note) }))
                reset();
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {!!data.notes.length && (
        <button
          className="ac-memory-clear"
          type="button"
          onClick={() => {
            if (
              confirm(tr("删除当前清单的所有记忆和对话？")) &&
              update({ notes: [] })
            )
              reset();
          }}
        >
          {tr("清空本地记忆")}
        </button>
      )}
    </section>
  );
}
