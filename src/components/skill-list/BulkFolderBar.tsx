import React, { useCallback, useRef, useState } from "react";
import { ChevronDown, Folder, FolderMinus, FolderPlus, X } from "lucide-react";
import { useDismissablePopover } from "../../hooks/useDismissablePopover";

interface BulkFolderBarProps {
  multiCount: number;
  existingFolderNames: string[];
  anySelectedInFolder: boolean;
  onAssignFolder: (folder: string | null) => Promise<void>;
  onClearSelection: () => void;
}

export const BulkFolderBar: React.FC<BulkFolderBarProps> = ({
  multiCount,
  existingFolderNames,
  anySelectedInFolder,
  onAssignFolder,
  onClearSelection,
}) => {
  const [bulkFolderName, setBulkFolderName] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismissablePopover(menuRef, menuOpen, closeMenu);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = bulkFolderName.trim();
    if (!name || bulkBusy) return;
    setBulkBusy(true);
    try {
      await onAssignFolder(name);
      setBulkFolderName("");
      onClearSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div
      className="multi-select-bar"
      role="region"
      aria-label="Bulk folder actions"
    >
      <div className="multi-select-left">
        <div className="multi-select-count">
          <span className="count-badge accent">{multiCount}</span>
          <span>selected</span>
        </div>

        <span className="multi-select-divider" aria-hidden="true" />

        <form className="multi-select-capsule" onSubmit={handleCreate}>
          <FolderPlus
            size={13}
            strokeWidth={1.8}
            className="multi-select-capsule-icon"
          />
          <input
            type="text"
            className="multi-select-capsule-input"
            placeholder="New folder…"
            value={bulkFolderName}
            onChange={(e) => setBulkFolderName(e.target.value)}
            disabled={bulkBusy}
          />
          <button
            type="submit"
            className={`multi-select-capsule-btn ${
              bulkFolderName.trim() ? "ready" : ""
            }`}
            disabled={!bulkFolderName.trim() || bulkBusy}
          >
            {bulkBusy ? "Creating…" : "Create"}
          </button>
        </form>

        {existingFolderNames.length > 0 && (
          <div ref={menuRef} style={{ position: "relative" }}>
            <button
              type="button"
              className="btn btn-bordered btn-sm"
              disabled={bulkBusy}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <Folder size={12} strokeWidth={1.8} />
              <span>Move to…</span>
              <ChevronDown size={11} strokeWidth={2} />
            </button>

            {menuOpen && (
              <div
                className="menu-popover"
                role="menu"
                style={{ left: 0, right: "auto", minWidth: 168 }}
              >
                {existingFolderNames.map((fname) => (
                  <button
                    key={fname}
                    type="button"
                    role="menuitem"
                    className="menu-popover-item"
                    onClick={async () => {
                      setMenuOpen(false);
                      setBulkBusy(true);
                      try {
                        await onAssignFolder(fname);
                        onClearSelection();
                      } finally {
                        setBulkBusy(false);
                      }
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 7,
                        minWidth: 0,
                      }}
                    >
                      <Folder size={13} strokeWidth={1.7} />
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {fname}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {anySelectedInFolder && (
          <button
            type="button"
            className="btn btn-bordered btn-sm"
            disabled={bulkBusy}
            onClick={async () => {
              setBulkBusy(true);
              try {
                await onAssignFolder(null);
                onClearSelection();
              } finally {
                setBulkBusy(false);
              }
            }}
          >
            <FolderMinus size={12} strokeWidth={1.8} />
            <span>Ungroup</span>
          </button>
        )}
      </div>

      <button
        type="button"
        className="icon-btn icon-btn-sm"
        title="Clear selection (Esc)"
        aria-label="Clear selection"
        onClick={() => {
          setMenuOpen(false);
          onClearSelection();
        }}
      >
        <X size={13} strokeWidth={2} />
      </button>
    </div>
  );
};
