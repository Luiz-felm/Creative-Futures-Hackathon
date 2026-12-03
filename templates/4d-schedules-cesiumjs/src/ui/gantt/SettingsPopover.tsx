import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Popover from "@mui/material/Popover";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

interface SettingsPopoverProps {
  anchorEl: HTMLElement | null;
  open: boolean;
  loop: boolean;
  speedDaysPerSec: number;
  disabled?: boolean;
  onClose: () => void;
  onToggleLoop: (next: boolean) => void;
  onSetSpeed: (next: number) => void;
  onResetRange: () => void;
}

export function SettingsPopover({
  anchorEl,
  open,
  loop,
  speedDaysPerSec,
  disabled = false,
  onClose,
  onToggleLoop,
  onSetSpeed,
  onResetRange,
}: SettingsPopoverProps) {
  const [draftSpeed, setDraftSpeed] = useState(speedDaysPerSec.toFixed(1));

  useEffect(() => {
    setDraftSpeed(speedDaysPerSec.toFixed(1));
  }, [speedDaysPerSec]);

  const commitSpeed = () => {
    const parsed = Number(draftSpeed);
    if (!Number.isFinite(parsed)) {
      setDraftSpeed(speedDaysPerSec.toFixed(1));
      return;
    }

    const clamped = Math.max(0.1, parsed);
    onSetSpeed(clamped);
    setDraftSpeed(clamped.toFixed(1));
  };

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      transformOrigin={{ vertical: "top", horizontal: "right" }}
    >
      <Box sx={{ p: 1.5, minWidth: 220 }}>
        <Stack spacing={1.25}>
          <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
            <Typography variant="body2">Loop playback</Typography>
            <Switch
              checked={loop}
              disabled={disabled}
              slotProps={{ input: { "aria-label": "Loop playback" } }}
              onChange={(e) => onToggleLoop(e.target.checked)}
            />
          </Stack>

          <TextField
            label="Days / second"
            type="number"
            size="small"
            value={draftSpeed}
            disabled={disabled}
            slotProps={{ htmlInput: { min: 0.1, step: 0.1 } }}
            onChange={(e) => setDraftSpeed(e.target.value)}
            onBlur={commitSpeed}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commitSpeed();
              }
            }}
          />

          <Button
            variant="outlined"
            size="small"
            disabled={disabled}
            onClick={() => {
              onResetRange();
              onClose();
            }}
          >
            Reset active range
          </Button>
        </Stack>
      </Box>
    </Popover>
  );
}
