import { describe, expect, it } from "vitest";

import { buildAiSessionViewModel } from "@/composables/useAiSessionViewModel";
import {
  createDefaultDrawioSession,
  createDefaultMermaidSession
} from "@/stores/aiShared";

describe("buildAiSessionViewModel", () => {
  it("returns thinking for running sessions with reasoning only", () => {
    const session = createDefaultMermaidSession();
    session.generating = true;
    session.thinkingText = "planning";
    session.hasStreamedContent = false;

    const viewModel = buildAiSessionViewModel({
      tool: "mermaid",
      stage: "running",
      session
    });

    expect(viewModel.panelStage).toBe("thinking");
    expect(viewModel.statusTitle.length).toBeGreaterThan(0);
  });

  it("returns adjust-pending for successful sessions reopened for adjustment", () => {
    const session = createDefaultDrawioSession();
    session.previewApplied = true;
    session.valid = true;
    session.proposal = "<mxfile />";
    session.composerMode = "adjust-pending";

    const viewModel = buildAiSessionViewModel({
      tool: "drawio",
      stage: "completed-success",
      session
    });

    expect(viewModel.panelStage).toBe("adjust-pending");
    expect(viewModel.composerEditable).toBe(true);
    expect(viewModel.statusMessage.length).toBeGreaterThan(0);
  });

  it("returns repairable failures for draw.io proposals", () => {
    const session = createDefaultDrawioSession();
    session.proposal = "<mxfile />";
    session.repairAvailable = true;
    session.error = "semantic error";

    const viewModel = buildAiSessionViewModel({
      tool: "drawio",
      stage: "completed-error",
      session
    });

    expect(viewModel.panelStage).toBe("failed-repairable");
    expect(viewModel.canRepair).toBe(true);
    expect(viewModel.repairLabel.length).toBeGreaterThan(0);
  });
});
