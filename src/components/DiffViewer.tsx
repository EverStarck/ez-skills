import React from "react";
import type { FileDiff } from "../types";

interface DiffViewerProps {
  diffs: FileDiff[];
}

export const DiffViewer: React.FC<DiffViewerProps> = ({ diffs }) => {
  return (
    <div className="diff">
      {diffs.map((fileDiff) => (
        <div key={fileDiff.path}>
          <div className="diff-file-header">
            <span>{fileDiff.path}</span>
            <span style={{ display: "inline-flex", gap: 6 }}>
              {fileDiff.additions > 0 && (
                <span className="diff-add-count">+{fileDiff.additions}</span>
              )}
              {fileDiff.deletions > 0 && (
                <span className="diff-del-count">−{fileDiff.deletions}</span>
              )}
            </span>
          </div>
          {fileDiff.hunks.map((hunk, hIdx) => (
            <div key={hIdx}>
              <div className="diff-hunk">{hunk.header}</div>
              {hunk.lines.map((line, lIdx) => (
                <div
                  key={lIdx}
                  className={`diff-line ${
                    line.kind === "add"
                      ? "add"
                      : line.kind === "delete"
                      ? "del"
                      : ""
                  }`}
                >
                  <span className="ln">{line.oldLine ?? ""}</span>
                  <span className="ln">{line.newLine ?? ""}</span>
                  <span className="sign">
                    {line.kind === "add"
                      ? "+"
                      : line.kind === "delete"
                      ? "−"
                      : " "}
                  </span>
                  <span className="code">{line.content || " "}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
