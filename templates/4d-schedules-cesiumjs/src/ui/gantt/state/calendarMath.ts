const DAY_MS = 24 * 60 * 60 * 1000;

export type CalendarCell = {
  ms: number;
  inCurrentMonth: boolean;
};

export type CellState =
  | "adjacent"
  | "disabled"
  | "today"
  | "range-start"
  | "range-end"
  | "in-range";

export function monthGrid(year: number, month: number): CalendarCell[] {
  const firstOfMonth = Date.UTC(year, month, 1);
  const firstDayOfWeek = new Date(firstOfMonth).getUTCDay();
  const startOffset = (firstDayOfWeek + 6) % 7;
  const gridStart = firstOfMonth - startOffset * DAY_MS;

  return Array.from({ length: 42 }, (_, index) => {
    const ms = gridStart + index * DAY_MS;
    const d = new Date(ms);
    return {
      ms,
      inCurrentMonth: d.getUTCFullYear() === year && d.getUTCMonth() === month,
    };
  });
}

export function classifyCell(
  cell: CalendarCell,
  pendingStart: number | null,
  pendingEnd: number | null,
  scheduleStartMs: number,
  scheduleEndMs: number,
  todayMs: number,
): CellState[] {
  const states: CellState[] = [];

  if (!cell.inCurrentMonth) {
    states.push("adjacent");
  }

  if (cell.ms < scheduleStartMs || cell.ms > scheduleEndMs) {
    states.push("disabled");
  }

  if (sameDay(cell.ms, todayMs)) {
    states.push("today");
  }

  if (pendingStart != null && sameDay(cell.ms, pendingStart)) {
    states.push("range-start");
  }

  if (pendingEnd != null && sameDay(cell.ms, pendingEnd)) {
    states.push("range-end");
  }

  if (
    pendingStart != null &&
    pendingEnd != null &&
    cell.ms > pendingStart &&
    cell.ms < pendingEnd
  ) {
    states.push("in-range");
  }

  return states;
}

export function yearSpan(year: number): [number, number] {
  const start = Math.floor(year / 10) * 10;
  return [start, start + 11];
}

export function yearsForSpan(year: number): number[] {
  const [start, end] = yearSpan(year);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function sameDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}
