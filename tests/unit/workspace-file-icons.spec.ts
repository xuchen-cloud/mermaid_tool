import { WORKSPACE_FILE_TYPE_OPTIONS } from "@/ui/icons/workspaceFileIcons";

describe("workspace file type options", () => {
  it("keeps creation entry points ordered as mermaid, drawio, then mindmap", () => {
    expect(WORKSPACE_FILE_TYPE_OPTIONS.map((option) => option.fileType)).toEqual([
      "mermaid",
      "drawio",
      "mindmap"
    ]);
  });
});
