import React, { useRef, useEffect } from "react";
import DOMPurify from "dompurify";

export function GoogleResult({
  grounding: { text, annotations, renderedContent },
}) {
  const host = useRef(null);
  useEffect(() => {
    const root =
      host.current.shadowRoot || host.current.attachShadow({ mode: "open" });
    const content = DOMPurify.sanitize("<div>" + renderedContent + "</div>", {
      RETURN_DOM_FRAGMENT: true,
    });
    for (const link of content.querySelectorAll("a")) {
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    }
    root.replaceChildren(content);
  }, [renderedContent]);
  const citations = annotations
    .filter((a) => /^https?:$/.test(URL.parse(a.url)?.protocol))
    .sort((a, b) => a.end_index - b.end_index);
  let pos = 0;
  return (
    <section className="ac-google">
      <strong>Google Search</strong>
      <div>
        {citations.map(({ url, title, end_index }, i) => {
          const passage = text.slice(pos, end_index);
          pos = end_index;
          return (
            <React.Fragment key={i}>
              {passage}
              <sup>
                <a href={url} title={title} target="_blank" rel="noreferrer">
                  [{i + 1}]
                </a>
              </sup>
            </React.Fragment>
          );
        })}
        {text.slice(pos)}
      </div>
      <div ref={host} />
    </section>
  );
}
