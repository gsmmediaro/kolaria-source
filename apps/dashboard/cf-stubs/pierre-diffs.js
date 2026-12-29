/** Cloudflare preview stub: plain text stand-in for @pierre/diffs. */
import { createElement } from "react";

function PlainDiff({ oldFile, newFile, className }) {
  const name = newFile?.name ?? oldFile?.name ?? "file";
  const oldText = String(oldFile?.contents ?? "");
  const newText = String(newFile?.contents ?? "");
  return createElement(
    "div",
    {
      className,
      "aria-label": `Changes in ${name}`,
      style: { display: "grid", gap: "0.75rem", fontFamily: "monospace" },
    },
    createElement(
      "pre",
      { style: { whiteSpace: "pre-wrap", margin: 0 } },
      oldText
    ),
    createElement(
      "pre",
      { style: { whiteSpace: "pre-wrap", margin: 0 } },
      newText
    )
  );
}

export function MultiFileDiff(props) {
  return createElement(PlainDiff, props);
}

export function FileDiff(props) {
  return createElement(PlainDiff, props);
}

export function Diff(props) {
  return createElement(PlainDiff, props);
}

export default {
  MultiFileDiff,
  FileDiff,
  Diff,
};
