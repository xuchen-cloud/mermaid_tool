import { describe, expect, it, vi } from "vitest";

import {
  createDrawioDriver,
  createMermaidDriver,
  createMindmapDriver
} from "@/ai-drivers";
import {
  createDefaultDrawioSession,
  createDefaultMermaidSession,
  createDefaultMindmapSession
} from "@/stores/aiShared";

describe("ai drivers", () => {
  it("builds Mermaid payloads in merge mode and exposes repairability", () => {
    const driver = createMermaidDriver({
      captureCurrent: () => "flowchart TD\nA-->B",
      validateProposal: async (content) => ({ valid: true, message: "", canonicalContent: content }),
      projectPreview: vi.fn(),
      applyProposal: vi.fn(),
      restoreOriginalIfNeeded: vi.fn()
    });

    const payload = driver.buildGeneratePayload({
      prompt: "Update diagram",
      mode: "modify",
      currentContent: "flowchart TD\nA-->B"
    });

    const session = createDefaultMermaidSession();
    session.hasProposal = true;
    session.lastValidationError = "invalid";

    expect(payload.mergeMode).toBe(true);
    expect(payload.currentCode).toContain("flowchart TD");
    expect(driver.canRepair(session)).toBe(true);
  });

  it("sanitizes draw.io XML and keeps new payloads out of merge mode", () => {
    const driver = createDrawioDriver({
      captureCurrent: () => "",
      validateProposal: async (content) => ({ valid: true, message: "", canonicalContent: content }),
      projectPreview: vi.fn(),
      applyProposal: vi.fn(),
      restoreOriginalIfNeeded: vi.fn()
    });

    const payload = driver.buildGeneratePayload({
      prompt: "New diagram",
      mode: "new",
      currentContent: ""
    });
    const sanitized = driver.sanitizeResult("```xml\n<mxfile><diagram></diagram></mxfile>\n```");

    const session = createDefaultDrawioSession();
    session.proposal = "<mxfile />";
    session.repairAvailable = true;
    session.error = "repair me";

    expect(payload.mergeMode).toBe(false);
    expect(sanitized.startsWith("<mxfile")).toBe(true);
    expect(driver.canRepair(session)).toBe(true);
  });

  it("sanitizes mindmap markdown and preserves execution metadata", () => {
    const driver = createMindmapDriver({
      captureCurrent: () => "# Root",
      validateProposal: async (content) => ({ valid: true, message: "", canonicalContent: content }),
      projectPreview: vi.fn(),
      applyProposal: vi.fn(),
      restoreOriginalIfNeeded: vi.fn()
    });

    const payload = driver.buildGeneratePayload({
      prompt: "Expand tree",
      mode: "modify",
      currentContent: "# Root",
      executionPlan: {
        executionPlanId: "plan-1",
        snapshotHash: "hash-1",
        tool: "mindmap",
        stage: "repair",
        selectionMode: "none",
        selectedSkillIds: [],
        selectedPrimarySkillIds: [],
        selectedAuxiliarySkillIds: [],
        selectedLibraryIds: [],
        reason: [],
        compiledProtocolProfile: "mindmap-v1",
        compiledPromptProfileVersion: "v1",
        createdAt: Date.now()
      },
      executionStage: "repair"
    });

    const session = createDefaultMindmapSession();
    session.proposal = "# Root\n- Child";
    session.repairAvailable = true;
    session.error = "invalid";

    expect(payload.executionPlanId).toBe("plan-1");
    expect(payload.executionStage).toBe("repair");
    expect(driver.sanitizeResult("notes\n# Root\n- Child")).toBe("# Root\n- Child");
    expect(driver.canRepair(session)).toBe(true);
  });
});
