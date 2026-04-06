import { BrainCircuit, FileCodeCorner, Workflow } from "@lucide/vue";
import type { Component } from "vue";

import type { WorkspaceFileType } from "@/types/workbench";

export interface WorkspaceFileTypeOption {
  fileType: WorkspaceFileType;
  emptyStateLabelKey: string;
  menuLabelKey: string;
  descriptionKey: string;
}

const FILE_TYPE_ICONS: Record<WorkspaceFileType, Component> = {
  mermaid: FileCodeCorner,
  drawio: Workflow,
  mindmap: BrainCircuit
};

export const WORKSPACE_FILE_TYPE_OPTIONS: WorkspaceFileTypeOption[] = [
  {
    fileType: "mermaid",
    emptyStateLabelKey: "workspace.newMermaidFile",
    menuLabelKey: "workspace.context.newMermaidFile",
    descriptionKey: "workbench.create.mermaid.description"
  },
  {
    fileType: "drawio",
    emptyStateLabelKey: "workspace.newDrawioFile",
    menuLabelKey: "workspace.context.newDrawioFile",
    descriptionKey: "workbench.create.drawio.description"
  },
  {
    fileType: "mindmap",
    emptyStateLabelKey: "workspace.newMindmapFile",
    menuLabelKey: "workspace.context.newMindmapFile",
    descriptionKey: "workbench.create.mindmap.description"
  }
];

export function getWorkspaceFileTypeIcon(fileType: WorkspaceFileType) {
  return FILE_TYPE_ICONS[fileType];
}
