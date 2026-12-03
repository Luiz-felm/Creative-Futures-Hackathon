import { useCallback, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import type { TaskTreeNode } from "./state/ganttModel";
import { TaskRow } from "./TaskRow";

export const ROW_HEIGHT = 28;
const HEADER_HEIGHT = 40;

interface TaskListPaneProps {
  visibleNodes: TaskTreeNode[];
  selectedTaskId: string | null;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onSelectTask: (taskId: string) => void;
  onToggleExpand: (taskId: string) => void;
  onRowMouseEnter?: (taskId: string, e: React.MouseEvent) => void;
  onRowMouseLeave?: () => void;
  onScroll?: (scrollTop: number) => void;
}

export function TaskListPane({
  visibleNodes,
  selectedTaskId,
  scrollRef,
  onSelectTask,
  onToggleExpand,
  onRowMouseEnter,
  onRowMouseLeave,
  onScroll,
}: TaskListPaneProps) {
  const [scrollTop, setScrollTop] = useState(0);
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const nextTop = (e.target as HTMLDivElement).scrollTop;
      setScrollTop(nextTop);
      onScroll?.(nextTop);
    },
    [onScroll],
  );

  const viewportHeight = scrollRef.current?.clientHeight ?? 0;
  const overscanRows = 8;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - overscanRows);
  const visibleRowCount = Math.ceil((viewportHeight || 1) / ROW_HEIGHT) + overscanRows * 2;
  const endIndex = Math.min(visibleNodes.length, startIndex + visibleRowCount);

  const windowedNodes = useMemo(
    () => visibleNodes.slice(startIndex, endIndex),
    [endIndex, startIndex, visibleNodes],
  );

  const offsetTop = startIndex * ROW_HEIGHT;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
      {/* column header */}
      <Box
        sx={{
          height: HEADER_HEIGHT,
          minHeight: HEADER_HEIGHT,
          display: "flex",
          alignItems: "center",
          px: 1.5,
          borderBottom: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          flexShrink: 0,
        }}
      >
        <Typography variant="caption" sx={{ fontWeight: 700, color: "text.secondary" }}>
          Task Name
        </Typography>
      </Box>

      {/* windowed scroll area */}
      <Box
        ref={scrollRef}
        onScroll={handleScroll}
        sx={{
          flex: 1,
          overflowY: "auto",
          overflowX: "hidden",
          "&::-webkit-scrollbar": { width: 10 },
          "&::-webkit-scrollbar-thumb": { bgcolor: "action.disabled", borderRadius: 5 },
        }}
      >
        <Box sx={{ height: visibleNodes.length * ROW_HEIGHT, position: "relative" }}>
          <Box sx={{ position: "absolute", left: 0, right: 0, top: offsetTop }}>
            {windowedNodes.map((node) => (
            <TaskRow
              key={node.taskId}
              node={node}
              isSelected={node.taskId === selectedTaskId}
              onSelect={onSelectTask}
              onToggleExpand={onToggleExpand}
              onMouseEnter={onRowMouseEnter}
              onMouseLeave={onRowMouseLeave}
            />
            ))}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
