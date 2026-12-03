import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import ListItemButton from "@mui/material/ListItemButton";
import Typography from "@mui/material/Typography";
import { Icon } from "@stratakit/mui";
import ChevronDownIcon from "@stratakit/icons/chevron-down.svg";
import ChevronRightIcon from "@stratakit/icons/chevron-right.svg";

import type { TaskTreeNode } from "./state/ganttModel";

const INDENT_PX = 16;
const ROW_HEIGHT = 28;

interface TaskRowProps {
  node: TaskTreeNode;
  isSelected: boolean;
  onSelect: (taskId: string) => void;
  onToggleExpand: (taskId: string) => void;
  onMouseEnter?: (taskId: string, e: React.MouseEvent) => void;
  onMouseLeave?: () => void;
}

export function TaskRow({
  node,
  isSelected,
  onSelect,
  onToggleExpand,
  onMouseEnter,
  onMouseLeave,
}: TaskRowProps) {
  const labelColor = node.isMilestone ? "info.main" : "text.primary";

  return (
    <ListItemButton
      component="div"
      nativeButton={false}
      id={`gantt-row-${node.taskId}`}
      selected={isSelected}
      disableGutters
      onClick={() => onSelect(node.taskId)}
      onMouseEnter={onMouseEnter ? (e) => onMouseEnter(node.taskId, e) : undefined}
      onMouseLeave={onMouseLeave}
      sx={{
        height: ROW_HEIGHT,
        minHeight: ROW_HEIGHT,
        maxHeight: ROW_HEIGHT,
        pl: 0.5,
        pr: 1,
        py: 0,
        overflow: "hidden",
        borderBottom: 1,
        borderColor: "divider",
        // Summary/parent rows read as group headers via a faint band.
        ...(node.isSummary && !isSelected ? { bgcolor: "action.hover" } : null),
        "&.Mui-selected": { bgcolor: "action.selected" },
      }}
    >
      {/* Indent guides — one vertical rule per ancestor level, centered so
          each line aligns under its parent's expand/collapse chevron. */}
      {Array.from({ length: node.depth }, (_, level) => (
        <Box
          key={level}
          aria-hidden="true"
          sx={{
            width: `${INDENT_PX}px`,
            minWidth: `${INDENT_PX}px`,
            alignSelf: "stretch",
            display: "flex",
            justifyContent: "center",
          }}
        >
          <Box sx={{ width: "1px", alignSelf: "stretch", bgcolor: "divider" }} />
        </Box>
      ))}

      {/* Expand / collapse chevron */}
      <Box
        sx={{
          width: 16,
          minWidth: 16,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {node.isSummary ? (
          <IconButton
            size="small"
            aria-label={node.isExpanded ? "Collapse task group" : "Expand task group"}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(node.taskId);
            }}
            sx={{
              p: 0,
              width: 16,
              height: 16,
              borderRadius: 0.5,
              color: "text.secondary",
              "&:focus-visible": {
                outline: "2px solid",
                outlineColor: "primary.main",
                outlineOffset: 1,
              },
            }}
          >
            <Icon
              href={node.isExpanded ? ChevronDownIcon : ChevronRightIcon}
              aria-hidden="true"
            />
          </IconButton>
        ) : null}
      </Box>

      <Typography
        variant="caption"
        noWrap
        sx={{
          flex: 1,
          color: labelColor,
          fontWeight: node.isSummary ? 700 : 400,
          ml: 0.5,
        }}
      >
        {node.name}
      </Typography>
    </ListItemButton>
  );
}
