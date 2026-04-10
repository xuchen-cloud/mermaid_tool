const {
  mockGetWorkspaceCapabilityTrustStatus,
  mockListSkillPackages,
  mockResolveCapabilityPlan,
  mockSetWorkspaceCapabilityTrustStatus
} = vi.hoisted(() => ({
  mockGetWorkspaceCapabilityTrustStatus: vi.fn(),
  mockListSkillPackages: vi.fn(),
  mockResolveCapabilityPlan: vi.fn(),
  mockSetWorkspaceCapabilityTrustStatus: vi.fn()
}));

vi.mock("@/services/aiService", () => ({
  createSkillPackage: vi.fn(),
  getAiShapeLibraryDetail: vi.fn(),
  getWorkspaceCapabilityTrustStatus: mockGetWorkspaceCapabilityTrustStatus,
  installSkillPackage: vi.fn(),
  listAiShapeLibraryPacks: vi.fn(),
  listSkillPackages: mockListSkillPackages,
  resolveCapabilityPlan: mockResolveCapabilityPlan,
  setWorkspaceCapabilityTrustStatus: mockSetWorkspaceCapabilityTrustStatus,
  setSkillPackageEnabled: vi.fn(),
  uninstallSkillPackage: vi.fn(),
  validateAiDrawioArtifact: vi.fn(),
  validateAiDrawioSemantics: vi.fn()
}));

import {
  applySlashSkillSelection,
  buildDrawioArtifactValidationDetails,
  filterSlashSkills,
  loadSkillPackages,
  loadWorkspaceCapabilityTrustStatus,
  resolveCapabilityPlanSnapshot,
  updateWorkspaceCapabilityTrustStatus,
  validateDrawioArtifact,
  validateDrawioSemanticTokens
} from "@/services/aiCapabilityService";
import type {
  CapabilityPlanSnapshot,
  ShapeLibraryPack
} from "@/types/workbench";

vi.mock("@/drawio/drawio-host.js", () => ({
  validateDrawioXml: vi.fn(async ({ xml }: { xml: string }) => xml)
}));

function createAwsPack(): ShapeLibraryPack {
  return {
    id: "aws4",
    tool: "drawio",
    syntaxKind: "drawio-style",
    vendorRevision: "test-v1",
    aliases: ["aws"],
    searchTags: ["cloud"],
    stylePrefixes: ["shape=mxgraph.aws4.", "resIcon=mxgraph.aws4."],
    allowedShapes: ["resourceIcon", "aws_cloud"],
    allowedParams: {
      resIcon: ["lambda", "s3"]
    },
    usageTemplates: [],
    degradeTo: ["rounded=1", "rectangle"],
    snippetTemplates: {
      generate: "Use registered aws4 icons only.",
      repair: "Repair aws4 icons with registered values only."
    },
    assetRefs: []
  };
}

function createDrawioSkill(
  id: string,
  title: string,
  keywords: string[],
  libraryRefs: string[] = []
): import("@/types/workbench").SkillPackageDescriptor {
  return {
    schemaVersion: 1,
    id,
    tool: "drawio",
    name: title,
    version: "1.0.0",
    description: `${title} skill`,
    enabled: true,
    triggers: {
      keywords,
      intents: [],
      mode: ["new", "modify"],
      inputSources: [],
      priority: 50
    },
    guidance: {
      generate: [],
      repair: []
    },
    libraries: libraryRefs,
    rules: [],
    output: {
      preferVisibleLabels: true,
      fallbackToStandardShapes: true
    },
    examples: [],
    source: "builtin",
    readOnly: true,
    format: "agent-skill-v1",
    entryFile: "SKILL.md"
  };
}

function createExecutionPlan(selectedLibraryIds: string[]): CapabilityPlanSnapshot {
  return {
    capabilityPlanId: "plan-1",
    snapshotHash: "hash-1",
    tool: "drawio",
    action: "create",
    stage: "generate",
    selectionMode: "auto",
    selectedPackageIds: [],
    selectedPrimaryPackageIds: [],
    selectedAuxiliaryPackageIds: [],
    selectedLibraryIds,
    reason: [],
    compiledProtocolProfile: "drawio-v1-guardrails",
    compiledPromptProfileVersion: "skill-package-registry-v1",
    createdAt: Date.now()
  };
}

describe("aiCapabilityService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filters slash skills against the active slash query", () => {
    const skills = [
      createDrawioSkill("aws-architecture", "AWS Architecture", ["aws", "lambda"], ["aws4"]),
      createDrawioSkill("bpmn-process", "BPMN Process", ["bpmn", "workflow"], ["bpmn", "flowchart"])
    ];

    const matches = filterSlashSkills(skills, "帮我生成 /aws");

    expect(matches.map((skill) => skill.id)).toEqual(["aws-architecture"]);
  });

  it("finds the sequence skill from an english slash query", () => {
    const skills = [
      createDrawioSkill("sequence-diagram", "Sequence Diagram", ["sequence diagram", "lifeline"], ["flowchart"]),
      createDrawioSkill("aws-architecture", "AWS Architecture", ["aws", "lambda"], ["aws4"])
    ];

    const matches = filterSlashSkills(skills, "Generate /sequence");

    expect(matches.map((skill) => skill.id)).toEqual(["sequence-diagram"]);
  });

  it("applies slash selection and freezes the manual skill choice", () => {
    const selection = applySlashSkillSelection(
      "Generate /aws",
      createDrawioSkill("aws-architecture", "AWS Architecture", ["aws"])
    );

    expect(selection).toEqual({
      prompt: "Generate ",
      manualPackageIds: ["aws-architecture"]
    });
  });

  it("flags vendor tokens when no library is selected", () => {
    const result = validateDrawioSemanticTokens(
      "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" parent=\"1\" vertex=\"1\" style=\"shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;\"><mxGeometry x=\"0\" y=\"0\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
      createExecutionPlan([]),
      [createAwsPack()]
    );

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "shape",
          packId: "aws4",
          reason: "library-not-selected"
        }),
        expect.objectContaining({
          key: "resIcon",
          packId: "aws4",
          reason: "library-not-selected"
        })
      ])
    );
  });

  it("accepts registered aws tokens when the library is selected", () => {
    const result = validateDrawioSemanticTokens(
      "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" parent=\"1\" vertex=\"1\" style=\"shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;\"><mxGeometry x=\"0\" y=\"0\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
      createExecutionPlan(["aws4"]),
      [createAwsPack()]
    );

    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("rejects unregistered aws icon params even when the library is selected", () => {
    const result = validateDrawioSemanticTokens(
      "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" parent=\"1\" vertex=\"1\" style=\"shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.unknown_service;\"><mxGeometry x=\"0\" y=\"0\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
      createExecutionPlan(["aws4"]),
      [createAwsPack()]
    );

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "resIcon",
          packId: "aws4",
          reason: "resIcon-not-registered"
        })
      ])
    );
    expect(result.message).toContain("failed registry-aware semantic validation");
  });

  it("returns structured artifact validation output for empty local draw.io diagrams", async () => {
    const result = await validateDrawioArtifact(
      "<mxfile><diagram id=\"page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/></root></mxGraphModel></diagram></mxfile>",
      createExecutionPlan([])
    );

    expect(result.valid).toBe(false);
    expect(result.failureStage).toBe("structure");
    expect(result.canonicalXml).toContain("<mxfile>");
    expect(result.repairMessage).toContain("empty diagram");
  });

  it("builds stable draw.io validation details from artifact results", () => {
    expect(
      buildDrawioArtifactValidationDetails({
        valid: false,
        canonicalXml: "<mxfile/>",
        issues: [
          {
            stage: "semantic",
            cellId: "2",
            key: "shape",
            value: "mxgraph.aws4.unknown",
            packId: "aws4",
            reason: "shape-not-registered",
            allowedValues: [],
            fallbackValues: [],
            legalCandidates: []
          },
          {
            stage: "semantic",
            cellId: "2",
            key: "resIcon",
            value: "mxgraph.aws4.unknown",
            packId: "aws4",
            reason: "shape-not-registered",
            allowedValues: [],
            fallbackValues: [],
            legalCandidates: []
          }
        ],
        repairMessage: "repair",
        failureStage: "semantic",
        selectedLibraries: ["aws4", "aws4"]
      })
    ).toEqual({
      failureStage: "semantic",
      repairTriggeredByValidator: true,
      issueCount: 2,
      issueReasons: ["shape-not-registered"],
      selectedLibraries: ["aws4"]
    });
  });

  it("forwards workspace roots to skill discovery and capability resolution", async () => {
    mockListSkillPackages.mockResolvedValueOnce([]);
    mockResolveCapabilityPlan.mockResolvedValueOnce({
      capabilityPlanId: "plan-1",
      snapshotHash: "hash-1"
    });

    await loadSkillPackages("drawio", "/workspace/project");
    await resolveCapabilityPlanSnapshot({
      tool: "drawio",
      prompt: "Create a sequence diagram",
      mode: "modify",
      workspaceRoot: "/workspace/project",
      manualPackageIds: ["sequence-diagram"]
    });

    expect(mockListSkillPackages).toHaveBeenCalledWith({
      tool: "drawio",
      workspaceRoot: "/workspace/project"
    });
    expect(mockResolveCapabilityPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: "drawio",
        workspaceRoot: "/workspace/project",
        manualPackageIds: ["sequence-diagram"]
      })
    );
  });

  it("delegates workspace trust reads and writes without frontend inference", async () => {
    const status = {
      workspaceRoot: "/workspace/project",
      trusted: true,
      trustRequired: false,
      flowdeskDiscovered: true,
      hasWorkspaceRules: true,
      projectSkillCount: 2
    };
    mockGetWorkspaceCapabilityTrustStatus.mockResolvedValueOnce(status);
    mockSetWorkspaceCapabilityTrustStatus.mockResolvedValueOnce(status);

    await expect(
      loadWorkspaceCapabilityTrustStatus({ workspaceRoot: "/workspace/project" })
    ).resolves.toEqual(status);
    await expect(
      updateWorkspaceCapabilityTrustStatus({
        workspaceRoot: "/workspace/project",
        trusted: true
      })
    ).resolves.toEqual(status);

    expect(mockGetWorkspaceCapabilityTrustStatus).toHaveBeenCalledWith({
      workspaceRoot: "/workspace/project"
    });
    expect(mockSetWorkspaceCapabilityTrustStatus).toHaveBeenCalledWith({
      workspaceRoot: "/workspace/project",
      trusted: true
    });
  });
});
