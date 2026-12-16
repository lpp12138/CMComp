import React, { createContext, useContext, useState, useCallback } from "react";
import { MenuZoom } from "./MenuZoom.jsx";

const Preview = createContext(null);
export const usePreview = () => useContext(Preview);

// Keep the lightbox outside the underlying form and scrollable card list.
// An AB pair is one gallery, with the tapped side selected first.
export function ImagePreview({ children }) {
  const [view, setView] = useState(null);
  const open = useCallback((booth, urls, index = 0, label = "社团头图") => {
    if (!urls[index]) return;
    const stories = urls.map((imageUrl, i) => ({
      id: i,
      imageUrl,
      cut: label !== "品书原图",
      name: booth.name,
      hall: booth.hall,
      space: booth.space,
    }));
    setView({ stories, index, label });
  }, []);
  return (
    <Preview.Provider value={open}>
      {children}
      {view && (
        <MenuZoom
          {...view}
          move={(index) => setView({ ...view, index })}
          close={() => setView(null)}
        />
      )}
    </Preview.Provider>
  );
}
