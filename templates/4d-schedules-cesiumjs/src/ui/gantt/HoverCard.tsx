import type { VirtualElement } from "@popperjs/core";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Popper from "@mui/material/Popper";
import Typography from "@mui/material/Typography";

import { durationLabel, formatDate } from "./ganttBridge";
import { colorTokenForAction, type TaskTreeNode } from "./state/ganttModel";

interface HoverCardProps {
  node: TaskTreeNode | null;
  cursorX: number;
  cursorY: number;
}

export function HoverCard({ node, cursorX, cursorY }: HoverCardProps) {
  const open = node != null;

  const anchorEl: VirtualElement = {
    getBoundingClientRect: () => {
      const x = cursorX + 16;
      const y = cursorY + 16;
      return {
        x,
        y,
        width: 0,
        height: 0,
        top: y,
        left: x,
        right: x,
        bottom: y,
        toJSON: () => ({}),
      };
    },
  };

  return (
    <Popper
      open={open}
      anchorEl={anchorEl}
      placement="right-start"
      modifiers={[
        { name: "flip", enabled: true },
        { name: "preventOverflow", enabled: true },
        { name: "offset", options: { offset: [0, 8] } },
      ]}
      sx={{ pointerEvents: "none", zIndex: 1400 }}
    >
      {node ? (
        <Paper elevation={8} sx={{ p: 1, minWidth: 220 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
            <Box
              aria-hidden="true"
              sx={{
                width: 8,
                height: 24,
                borderRadius: 0.5,
                bgcolor: colorTokenForAction(node.action),
                flexShrink: 0,
              }}
            />
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {node.name}
            </Typography>
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.75 }}>
            {formatDate(node.effectiveStartMs)} {" -> "} {formatDate(node.effectiveFinishMs)}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25 }}>
            {durationLabel(node.effectiveStartMs, node.effectiveFinishMs, node.isMilestone)}
          </Typography>
        </Paper>
      ) : null}
    </Popper>
  );
}
