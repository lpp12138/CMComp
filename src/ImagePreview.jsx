import React, { createContext, useContext, useState, useCallback } from "react";
import { MenuZoom } from "./MenuZoom.jsx";

const Preview = createContext(null);
const UpdateCut = createContext(null);

// If a user zoomed the cached cut, follow the same booth's replacement.
export function usePreviewCut(booth) {
  const update = useContext(UpdateCut);
  React.useEffect(() => {
    if (booth?.id && booth.thumbnailUrl)
      update?.(booth.id, [booth.thumbnailUrl, booth.secondThumbnailUrl].filter(Boolean));
  }, [booth?.id, booth?.thumbnailUrl, booth?.secondThumbnailUrl, update]);
}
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
    setView({ stories, index, label, boothId: booth.id });
  }, []);
  const update = useCallback((id, urls) => {
    setView(current => {
      if (current?.boothId !== id || current.label !== "社团头图") return current;
      if (current.stories.length === urls.length &&
          current.stories.every((story, i) => story.imageUrl === urls[i])) return current;
      return {
        ...current,
        index: Math.min(current.index, urls.length - 1),
        stories: urls.map((imageUrl, i) => ({ ...current.stories[0], id: i, imageUrl })),
      };
    });
  }, []);
  return (
    <Preview.Provider value={open}>
      <UpdateCut.Provider value={update}>{children}</UpdateCut.Provider>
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
