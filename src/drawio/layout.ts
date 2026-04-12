export const DEFAULT_SPLIT_HANDLE_HIT_AREA = 12;
export const DRAWIO_RAIL_HIT_AREA = 5;
// Keep the docked draw.io rail clear of the workspace splitter handle so the
// collapsed panel affordance remains clickable.
export const DRAWIO_ADJACENT_WORKSPACE_RAIL_WIDTH = DEFAULT_SPLIT_HANDLE_HIT_AREA;

export function resolveDrawioLeftSafeInset(workspaceSidebarCollapsed: boolean) {
  return workspaceSidebarCollapsed ? DEFAULT_SPLIT_HANDLE_HIT_AREA : DRAWIO_ADJACENT_WORKSPACE_RAIL_WIDTH;
}
