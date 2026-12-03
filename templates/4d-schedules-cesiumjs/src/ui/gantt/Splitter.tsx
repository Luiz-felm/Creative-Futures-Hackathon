import { useCallback, useRef } from "react";
import Box from "@mui/material/Box";

const MIN_WIDTH = 120;
const MAX_WIDTH = 600;

interface SplitterProps {
  listWidth: number;
  onWidthChange: (newWidth: number) => void;
}

/** Themed draggable column separator for the task-list / timeline split. */
export function Splitter({ listWidth, onWidthChange }: SplitterProps) {
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null);

  const onMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!dragState.current) return;
      const delta = e.clientX - dragState.current.startX;
      const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, dragState.current.startWidth + delta));
      onWidthChange(next);
    },
    [onWidthChange],
  );

  const onMouseUp = useCallback(() => {
    dragState.current = null;
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
  }, [onMouseMove]);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragState.current = { startX: e.clientX, startWidth: listWidth };
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    },
    [listWidth, onMouseMove, onMouseUp],
  );

  return (
    <Box
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={listWidth}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      tabIndex={0}
      onMouseDown={onMouseDown}
      sx={{
        width: 4,
        flexShrink: 0,
        cursor: "col-resize",
        bgcolor: "transparent",
        "&:hover": { bgcolor: "primary.main", opacity: 0.4 },
        "&:focus-visible": { outline: 2, outlineOffset: 0, outlineColor: "primary.main" },
        transition: "background-color 0.15s",
        "@media (prefers-reduced-motion: reduce)": { transition: "none" },
      }}
    />
  );
}
