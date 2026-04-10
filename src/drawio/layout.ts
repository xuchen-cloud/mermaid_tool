import {
  CENTER_SPLIT_HANDLE_EDITOR_OVERLAP,
  WORKSPACE_SIDEBAR_HANDLE_HIT_AREA
} from "@/layout/shell";

export const DRAWIO_RAIL_HIT_AREA = 5;

export function resolveDrawioLeftSafeInset(hasWorkspaceShell: boolean) {
  return hasWorkspaceShell ? WORKSPACE_SIDEBAR_HANDLE_HIT_AREA : 0;
}

export function resolveDrawioRightSafeInset(hasAdjacentDockHandle: boolean) {
  return hasAdjacentDockHandle ? CENTER_SPLIT_HANDLE_EDITOR_OVERLAP : 0;
}
