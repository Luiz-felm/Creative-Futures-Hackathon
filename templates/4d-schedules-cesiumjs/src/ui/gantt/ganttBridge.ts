const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(value: number): string {
  return value.toString().padStart(2, "0");
}

function dateParts(ms: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const date = new Date(ms);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
  };
}

export function formatDate(ms: number): string {
  const { year, month, day } = dateParts(ms);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function formatDateTime(ms: number): string {
  const { year, month, day, hour, minute } = dateParts(ms);
  return `${year}-${pad2(month)}-${pad2(day)} ${pad2(hour)}:${pad2(minute)}`;
}

export function daysBetween(aMs: number, bMs: number): number {
  return Math.abs(bMs - aMs) / DAY_MS;
}

export function durationLabel(
  startMs: number,
  finishMs: number,
  isMilestone: boolean,
): string {
  if (isMilestone) {
    return "Milestone";
  }

  const days = Math.floor(daysBetween(startMs, finishMs));
  if (days < 1) {
    return "<1 day";
  }

  if (days === 1) {
    return "1 day";
  }

  return `${days} days`;
}

export function speedLabel(daysPerSec: number): string {
  return `${daysPerSec.toFixed(1)} d/s`;
}
