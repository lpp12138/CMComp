import React, { useRef, useState } from "react";

export function BoothSearchInput({ query, search, onEnter, ...props }) {
  // Keep intermediate IME updates local to avoid refiltering and saving them.
  const [draft, setDraft] = useState(null);
  const composing = useRef(false);
  return (
    <input
      {...props}
      type="search"
      value={draft ?? query}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onChange={(e) => {
        if (composing.current || e.nativeEvent.isComposing)
          setDraft(e.currentTarget.value);
        else search(e.currentTarget.value);
      }}
      onCompositionEnd={(e) => {
        composing.current = false;
        setDraft(null);
        search(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (
          e.key === "Enter" &&
          !composing.current &&
          !e.nativeEvent.isComposing &&
          e.nativeEvent.keyCode !== 229 &&
          query.trim()
        )
          onEnter?.();
      }}
    />
  );
}
