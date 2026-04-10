import {
  applySlashSkillSelection,
  filterSlashSkills,
  validateDrawioSemanticTokens
} from "@/services/aiCapabilityService";
import type {
  AiExecutionPlanSnapshot,
  AiSkillDescriptor,
  ShapeLibraryPack
} from "@/types/workbench";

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
): AiSkillDescriptor {
  return {
    schemaVersion: 1,
    id,
    tool: "drawio",
    title,
    version: "1.0.0",
    description: `${title} skill`,
    enabled: true,
    match: {
      keywords,
      intents: [],
      mode: ["new", "modify"],
      inputSources: [],
      priority: 50
    },
    promptFragments: {
      generate: [],
      repair: []
    },
    libraryRefs,
    protocolRules: [],
    outputPolicy: {
      preferVisibleLabels: true,
      fallbackToStandardShapes: true
    },
    examples: [],
    source: "builtin",
    readOnly: true
  };
}

function createExecutionPlan(selectedLibraryIds: string[]): AiExecutionPlanSnapshot {
  return {
    executionPlanId: "plan-1",
    snapshotHash: "hash-1",
    tool: "drawio",
    stage: "generate",
    selectionMode: "auto",
    selectedSkillIds: [],
    selectedPrimarySkillIds: [],
    selectedAuxiliarySkillIds: [],
    selectedLibraryIds,
    reason: [],
    compiledProtocolProfile: "drawio-tool-runtime-v1",
    compiledPromptProfileVersion: "capability-platform-v2",
    createdAt: Date.now()
  };
}

describe("aiCapabilityService", () => {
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
      manualSkillIds: ["aws-architecture"]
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
});
