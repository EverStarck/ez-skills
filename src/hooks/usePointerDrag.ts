import { useEffect, useRef, useState } from "react";
import type { Skill } from "../types";

export interface DragState {
  ids: string[];
  label: string;
  x: number;
  y: number;
}

interface UsePointerDragOpts {
  skills: Skill[];
  onSetSkillGroup: (skillId: string, group: string | null) => Promise<void>;
  onSetSkillGroupBulk: (skillIds: string[], group: string | null) => Promise<void>;
  onDropSkillOnProfile: (
    skillIds: string[],
    targetProfileId: string,
    copy: boolean
  ) => Promise<void>;
  onClearSelection: () => void;
}

export function usePointerDrag({
  skills,
  onSetSkillGroup,
  onSetSkillGroupBulk,
  onDropSkillOnProfile,
  onClearSelection,
}: UsePointerDragOpts) {
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropFolder, setDropFolder] = useState<string | "__ungrouped__" | null>(
    null
  );
  const dragPendingRef = useRef<{
    ids: string[];
    label: string;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const highlightedProfileElRef = useRef<Element | null>(null);

  useEffect(() => {
    const clearProfileHighlight = () => {
      if (highlightedProfileElRef.current) {
        highlightedProfileElRef.current.classList.remove("drop-target");
        highlightedProfileElRef.current = null;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const pending = dragPendingRef.current;
      if (!pending) return;

      if (!pending.active) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        if (Math.hypot(dx, dy) < 5) return;
        pending.active = true;
        document.body.classList.add("is-dragging-skill");
      }

      setDragState({
        ids: pending.ids,
        label: pending.label,
        x: e.clientX,
        y: e.clientY,
      });

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const folderEl = el?.closest("[data-drop-folder]") as HTMLElement | null;
      const ungroupedEl = el?.closest(
        "[data-drop-ungrouped]"
      ) as HTMLElement | null;
      const profileEl = el?.closest("[data-drop-profile]") as HTMLElement | null;

      clearProfileHighlight();
      if (folderEl) {
        setDropFolder(folderEl.dataset.dropFolder ?? null);
      } else if (profileEl) {
        setDropFolder(null);
        profileEl.classList.add("drop-target");
        highlightedProfileElRef.current = profileEl;
      } else if (ungroupedEl) {
        setDropFolder("__ungrouped__");
      } else {
        setDropFolder(null);
      }
    };

    const onPointerUp = async (e: PointerEvent) => {
      const pending = dragPendingRef.current;
      dragPendingRef.current = null;
      document.body.classList.remove("is-dragging-skill");
      clearProfileHighlight();

      if (!pending || !pending.active) {
        setDragState(null);
        setDropFolder(null);
        return;
      }

      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const folderEl = el?.closest("[data-drop-folder]") as HTMLElement | null;
      const ungroupedEl = el?.closest(
        "[data-drop-ungrouped]"
      ) as HTMLElement | null;
      const profileEl = el?.closest("[data-drop-profile]") as HTMLElement | null;

      const ids = pending.ids;
      setDragState(null);
      setDropFolder(null);

      if (folderEl && folderEl.dataset.dropFolder) {
        const targetFolder = folderEl.dataset.dropFolder;
        if (ids.length > 1) {
          await onSetSkillGroupBulk(ids, targetFolder);
          onClearSelection();
        } else {
          await onSetSkillGroup(ids[0], targetFolder);
        }
      } else if (profileEl && profileEl.dataset.dropProfile) {
        await onDropSkillOnProfile(ids, profileEl.dataset.dropProfile, e.altKey);
        if (ids.length > 1) onClearSelection();
      } else if (ungroupedEl) {
        const groupedIds = ids.filter((id) =>
          skills.some((s) => s.id === id && Boolean(s.group))
        );
        if (groupedIds.length > 1) {
          await onSetSkillGroupBulk(groupedIds, null);
          onClearSelection();
        } else if (groupedIds.length === 1) {
          await onSetSkillGroup(groupedIds[0], null);
        }
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      document.body.classList.remove("is-dragging-skill");
      clearProfileHighlight();
    };
  }, [
    skills,
    onSetSkillGroup,
    onSetSkillGroupBulk,
    onDropSkillOnProfile,
    onClearSelection,
  ]);

  const startPendingDrag = (
    ids: string[],
    label: string,
    startX: number,
    startY: number
  ) => {
    dragPendingRef.current = { ids, label, startX, startY, active: false };
  };

  return {
    dragState,
    dropFolder,
    suppressNextClickRef,
    startPendingDrag,
  };
}
