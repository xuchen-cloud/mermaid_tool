export type DrawioHostMenuModelId = "diagram" | "insert";

export type DrawioHostMenuSeparatorNode = {
  kind: "separator";
};

export type DrawioHostMenuActionNode = {
  kind: "item";
  label: string;
  commandId: string | null;
  enabled: boolean;
  checked: boolean;
  shortcut: string | null;
};

export type DrawioHostMenuSubmenuNode = {
  kind: "submenu";
  label: string;
  enabled: boolean;
  shortcut: string | null;
  children: DrawioHostMenuNode[];
};

export type DrawioHostMenuNode =
  | DrawioHostMenuSeparatorNode
  | DrawioHostMenuActionNode
  | DrawioHostMenuSubmenuNode;
