import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { formatDate } from "./ganttBridge";

interface StatusBarProps {
  taskCount: number;
  scheduleStartMs: number;
  scheduleEndMs: number;
  playheadMs: number;
}

/** Bottom status bar: task count, schedule date range, current playhead date. */
export function StatusBar({ taskCount, scheduleStartMs, scheduleEndMs, playheadMs }: StatusBarProps) {
  return (
    <Box
      component="footer"
      aria-label="Schedule status"
      sx={{
        height: 28,
        minHeight: 28,
        borderTop: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        px: 1.5,
        flexShrink: 0,
      }}
    >
      <Stack
        direction="row"
        spacing={2}
        sx={{ height: "100%", alignItems: "center" }}
      >
        <Typography variant="caption" color="text.secondary">
          Tasks:&nbsp;{taskCount}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {formatDate(scheduleStartMs)}&nbsp;→&nbsp;{formatDate(scheduleEndMs)}
        </Typography>
        <Typography variant="caption" color="text.secondary" aria-live="polite" aria-atomic="true">
          Date:&nbsp;{formatDate(playheadMs)}
        </Typography>
      </Stack>
    </Box>
  );
}
