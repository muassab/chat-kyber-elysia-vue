import type { KyberDiffPayload } from "./types";

export function applyKyberDiff<T>(rows: readonly T[], event: KyberDiffPayload<T>): T[] {
  const next = rows.slice();
  if (event.kind === "added") {
    if (event.row !== undefined) {
      next.splice(event.newIndex ?? next.length, 0, event.row);
    }
    return next;
  }
  if (event.kind === "removed") {
    if (event.oldIndex !== undefined) {
      next.splice(event.oldIndex, 1);
    }
    return next;
  }
  if (event.oldIndex !== undefined) {
    next.splice(event.oldIndex, 1);
    if (event.row !== undefined) {
      next.splice(event.newIndex ?? event.oldIndex, 0, event.row);
    }
  }
  return next;
}
