export const DEFAULT_SPLIT_HANDLE_HIT_AREA = 12;
export const DRAWIO_RAIL_HIT_AREA = 5;
export const DRAWIO_ADJACENT_WORKSPACE_RAIL_WIDTH = DRAWIO_RAIL_HIT_AREA;

export function resolveDrawioLeftSafeInset(workspaceSidebarCollapsed: boolean) {
  return workspaceSidebarCollapsed ? DEFAULT_SPLIT_HANDLE_HIT_AREA : DRAWIO_ADJACENT_WORKSPACE_RAIL_WIDTH;
}
