import React, { useState, useEffect, useRef } from "react";
import { Brain, ChevronLeft, Pencil, Trash2 } from "lucide-react";
import {
  maxNotes,
  maxNoteLength,
  memoryKey,
  readMemory,
  saveMemory,
  canKeepChat,
} from "./chatMemory.js";
import { tr } from "./i18n.js";
import "./chat-memory.css";

export function useChatMemory(storageKey, onReset) {
  const [memory, setMemory] = useState(() => readMemory(storageKey));
  const latestMemory = useRef(memory);
  const [lines, setLines] = useState(() => memory.history);
  const restored = useRef(memory.history.length > 0);
  const [notice, say] = useState("");
  const storageError = "本地记忆无法保存，请检查设备存储空间和浏览器权限。";
  const unavailable = memory.unavailable ? storageError : notice;
  useEffect(() => {
    function refresh(event) {
      const key = event.type === "storage" ? event.key : event.detail;
      if (key !== null && key !== storageKey) return;
      const next = readMemory(storageKey);
      if (
        key !== null &&
        JSON.stringify(next) === JSON.stringify(latestMemory.current)
      )
        return;
      const keep = key !== null && canKeepChat(latestMemory.current, next);
      latestMemory.current = next;
      setMemory(next);
      if (keep) return;
      onReset?.(true);
      restored.current = next.history.length > 0;
      setLines(next.history);
      say("");
    }
    window.addEventListener("storage", refresh);
    window.addEventListener("cmcomp-memory", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("cmcomp-memory", refresh);
    };
  }, [storageKey, onReset]);
  function memoryCurrent() {
    const next = readMemory(storageKey);
    if (
      memory === latestMemory.current &&
      JSON.stringify(next) === JSON.stringify(memory)
    )
      return true;
    const keep =
      canKeepChat(latestMemory.current, next) && canKeepChat(memory, next);
    latestMemory.current = next;
    setMemory(next);
    if (keep) return true;
    restored.current = next.history.length > 0;
    setLines(next.history);
    onReset?.(true);
    return false;
  }
  function updateMemory(patch, message = "") {
    if (!memoryCurrent()) return false;
    // A pending reply may still hold the state from before a storage event.
    const current = latestMemory.current;
    if (
      patch.notes &&
      JSON.stringify(current.notes) !== JSON.stringify(memory.notes)
    )
      return false;
    const reset =
      patch.enabled === false ||
      (patch.notes && memory.notes.some((n) => !patch.notes.includes(n)));
    try {
      // Only the conversation has a live transcript. Settings must never
      // restore stale lines after "resume" was switched off and back on.
      const history = onReset ? lines : current.history;
      const next = saveMemory(storageKey, {
        ...current,
        ...patch,
        history: reset ? [] : (patch.history ?? history),
      });
      latestMemory.current = next;
      setMemory(next);
      if (reset) {
        restored.current = false;
        setLines([]);
        onReset?.(false);
      }
      // The browser only sends storage events to other documents.
      window.dispatchEvent(
        new CustomEvent("cmcomp-memory", { detail: storageKey }),
      );
      say(message);
      return true;
    } catch {
      say(storageError);
      return false;
    }
  }
  function storeNote(value, previous = null) {
    const note = value.trim();
    if (!note || note.length > maxNoteLength) {
      say("每条记忆最多 240 个字符");
      return false;
    }
    if (previous !== null && !memory.notes.includes(previous)) return false;
    if (memory.notes.includes(note) && note !== previous) {
      say("这条记忆已经存在");
      return false;
    }
    if (previous === null && memory.notes.length >= maxNotes) {
      say("记忆已满，请先删除一条");
      return false;
    }
    const notes =
      previous === null
        ? [note, ...memory.notes]
        : memory.notes.map((n) => (n === previous ? note : n));
    return updateMemory(
      { notes },
      memory.enabled ? "已保存到本地记忆" : "已保存，记忆已暂停使用",
    );
  }
  return {
    memory,
    lines,
    setLines,
    restored,
    say,
    unavailable,
    memoryCurrent,
    updateMemory,
    storeNote,
  };
}

export function ChatMemorySettings({ t, local, viewGit, base }) {
  if (!t) return null;
  const storageKey = memoryKey({ t, isLocal: local, viewGit }, base);
  return <ScopedMemorySettings key={storageKey} storageKey={storageKey} />;
}

function ScopedMemorySettings({ storageKey }) {
  const { memory, updateMemory, storeNote, unavailable } =
    useChatMemory(storageKey);
  return (
    <ChatMemory
      data={memory}
      hasChat={memory.history.length > 0}
      update={updateMemory}
      storeNote={storeNote}
      notice={unavailable}
    />
  );
}

export function ChatMemory({ data, hasChat, update, storeNote, back, notice }) {
  const [edit, setEdit] = useState(null);
  const [value, setValue] = useState("");
  function reset() {
    setEdit(null);
    setValue("");
  }
  useEffect(() => {
    if (edit !== null && !data.notes.includes(edit)) reset();
  }, [edit, data.notes]);
  const save = () => {
    if (storeNote(value, edit)) reset();
  };
  return (
    <section
      className={back ? "ac-memory" : "panel agent-box memory-settings"}
      aria-label={tr("本地记忆")}
    >
      {back ? (
        <div className="ac-memory-title">
          <button type="button" onClick={back}>
            <ChevronLeft />
            {tr("返回对话")}
          </button>
          <strong>
            {tr("本地记忆")} · {data.notes.length}/{maxNotes}
          </strong>
        </div>
      ) : (
        <h3>
          <Brain />
          {tr("本地记忆")} · {data.notes.length}/{maxNotes}
        </h3>
      )}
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
