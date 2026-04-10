import {
  buildAiDrawioRequestPayload,
  buildAiMindmapRequestPayload,
  buildAiRequestPayload,
  normalizeAiDrawioXmlProposal,
  resolveAiAction
} from "@/ai-utils.js";

describe("ai-utils drawio normalization", () => {
  it("upgrades literal br labels to html-capable wrapped labels", () => {
    const normalized = normalizeAiDrawioXmlProposal(
      "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Encoder Layer 1&lt;br&gt;(Multi-Head Attention)\" style=\"rounded=1;\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"40\" y=\"40\" width=\"160\" height=\"80\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>"
    );

    const document = new DOMParser().parseFromString(normalized, "application/xml");
    const cell = document.querySelector("mxCell[id='2']");

    expect(cell?.getAttribute("value")).toBe("Encoder Layer 1<br>(Multi-Head Attention)");
    expect(cell?.getAttribute("style")).toContain("html=1");
    expect(cell?.getAttribute("style")).toContain("whiteSpace=wrap");
  });

  it("converts literal backslash-n labels into draw.io multiline labels", () => {
    const normalized = normalizeAiDrawioXmlProposal(
      "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"start\" value=\"开始\\n每月6日生成上月符合条件账单\" style=\"rounded=1;align=center;\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"40\" y=\"40\" width=\"220\" height=\"60\" as=\"geometry\"/></mxCell><mxCell id=\"edge-1\" value=\"是\\n需复核\" style=\"endArrow=block;\" edge=\"1\" parent=\"1\" source=\"start\" target=\"start\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>"
    );

    const document = new DOMParser().parseFromString(normalized, "application/xml");
    const start = document.querySelector("mxCell[id='start']");
    const edge = document.querySelector("mxCell[id='edge-1']");

    expect(start?.getAttribute("value")).toBe("开始<br>每月6日生成上月符合条件账单");
    expect(start?.getAttribute("style")).toContain("html=1");
    expect(start?.getAttribute("style")).toContain("whiteSpace=wrap");
    expect(edge?.getAttribute("value")).toBe("是<br>需复核");
    expect(edge?.getAttribute("style")).toContain("html=1");
  });

  it("adds orthogonal connector defaults to edge cells that omit them", () => {
    const normalized = normalizeAiDrawioXmlProposal(
      "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"A\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"80\" height=\"40\" as=\"geometry\"/></mxCell><mxCell id=\"3\" value=\"B\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"180\" y=\"20\" width=\"80\" height=\"40\" as=\"geometry\"/></mxCell><mxCell id=\"4\" edge=\"1\" parent=\"1\" source=\"2\" target=\"3\" style=\"endArrow=block;\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>"
    );

    const document = new DOMParser().parseFromString(normalized, "application/xml");
    const cell = document.querySelector("mxCell[id='4']");
    const style = cell?.getAttribute("style") ?? "";

    expect(style).toContain("endArrow=block");
    expect(style).toContain("edgeStyle=orthogonalEdgeStyle");
    expect(style).toContain("orthogonalLoop=1");
    expect(style).toContain("jettySize=auto");
    expect(style).toContain("html=1");
  });

  it("reanchors collapsed sequence messages onto per-row invisible ports", () => {
    const normalized = normalizeAiDrawioXmlProposal(
      "<mxfile><diagram id=\"page-1\" name=\"Sequence\"><mxGraphModel pageHeight=\"500\"><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"p1\" value=\"User\" vertex=\"1\" parent=\"1\" style=\"rounded=1;\"><mxGeometry x=\"40\" y=\"20\" width=\"120\" height=\"40\" as=\"geometry\"/></mxCell><mxCell id=\"p2\" value=\"Frontend\" vertex=\"1\" parent=\"1\" style=\"rounded=1;\"><mxGeometry x=\"220\" y=\"20\" width=\"120\" height=\"40\" as=\"geometry\"/></mxCell><mxCell id=\"p3\" value=\"Service\" vertex=\"1\" parent=\"1\" style=\"rounded=1;\"><mxGeometry x=\"400\" y=\"20\" width=\"120\" height=\"40\" as=\"geometry\"/></mxCell><mxCell id=\"lp1\" vertex=\"1\" parent=\"1\" style=\"opacity=0;outlineConnect=0;\"><mxGeometry x=\"100\" y=\"360\" as=\"geometry\"/></mxCell><mxCell id=\"lp2\" vertex=\"1\" parent=\"1\" style=\"opacity=0;outlineConnect=0;\"><mxGeometry x=\"280\" y=\"360\" as=\"geometry\"/></mxCell><mxCell id=\"lp3\" vertex=\"1\" parent=\"1\" style=\"opacity=0;outlineConnect=0;\"><mxGeometry x=\"460\" y=\"360\" as=\"geometry\"/></mxCell><mxCell id=\"ll1\" edge=\"1\" parent=\"1\" source=\"p1\" target=\"lp1\" style=\"endArrow=none;dashed=1;\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell><mxCell id=\"ll2\" edge=\"1\" parent=\"1\" source=\"p2\" target=\"lp2\" style=\"endArrow=none;dashed=1;\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell><mxCell id=\"ll3\" edge=\"1\" parent=\"1\" source=\"p3\" target=\"lp3\" style=\"endArrow=none;dashed=1;\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell><mxCell id=\"m1\" edge=\"1\" parent=\"1\" source=\"p1\" target=\"p2\" value=\"1. Browse\" style=\"endArrow=classic;\"><mxGeometry relative=\"1\" as=\"geometry\"><mxPoint y=\"100\" as=\"sourcePoint\"/></mxGeometry></mxCell><mxCell id=\"m2\" edge=\"1\" parent=\"1\" source=\"p2\" target=\"p3\" value=\"2. Query\" style=\"endArrow=classic;\"><mxGeometry relative=\"1\" as=\"geometry\"><mxPoint y=\"140\" as=\"sourcePoint\"/></mxGeometry></mxCell><mxCell id=\"m3\" edge=\"1\" parent=\"1\" source=\"p3\" target=\"p2\" value=\"3. Return\" style=\"endArrow=classic;dashPattern=1 2;\"><mxGeometry relative=\"1\" as=\"geometry\"><mxPoint y=\"180\" as=\"sourcePoint\"/></mxGeometry></mxCell></root></mxGraphModel></diagram></mxfile>"
    );

    const document = new DOMParser().parseFromString(normalized, "application/xml");
    const m1 = document.querySelector("mxCell[id='m1']");
    const m2 = document.querySelector("mxCell[id='m2']");
    const m3 = document.querySelector("mxCell[id='m3']");

    const m1Source = document.querySelector(`mxCell[id='${m1?.getAttribute("source")}'] mxGeometry`);
    const m1Target = document.querySelector(`mxCell[id='${m1?.getAttribute("target")}'] mxGeometry`);
    const m2Source = document.querySelector(`mxCell[id='${m2?.getAttribute("source")}'] mxGeometry`);
    const m3Source = document.querySelector(`mxCell[id='${m3?.getAttribute("source")}'] mxGeometry`);

    expect(m1?.getAttribute("source")).not.toBe("p1");
    expect(m1?.getAttribute("target")).not.toBe("p2");
    expect(Number(m1Source?.getAttribute("y"))).toBe(120);
    expect(Number(m1Target?.getAttribute("y"))).toBe(120);
    expect(Number(m2Source?.getAttribute("y"))).toBe(140);
    expect(Number(m3Source?.getAttribute("y"))).toBe(180);
  });

  it("repairs messages attached to tall legacy lifeline bars", () => {
    const normalized = normalizeAiDrawioXmlProposal(
      "<mxfile><diagram id=\"page-1\" name=\"Sequence\"><mxGraphModel pageHeight=\"780\"><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"p1\" value=\"User\" vertex=\"1\" parent=\"1\" style=\"rounded=1;\"><mxGeometry x=\"20\" y=\"20\" width=\"100\" height=\"60\" as=\"geometry\"/></mxCell><mxCell id=\"p2\" value=\"Store\" vertex=\"1\" parent=\"1\" style=\"rounded=1;\"><mxGeometry x=\"140\" y=\"20\" width=\"100\" height=\"60\" as=\"geometry\"/></mxCell><mxCell id=\"p3\" value=\"Order\" vertex=\"1\" parent=\"1\" style=\"rounded=1;\"><mxGeometry x=\"260\" y=\"20\" width=\"100\" height=\"60\" as=\"geometry\"/></mxCell><mxCell id=\"l1\" vertex=\"1\" parent=\"1\" style=\"strokeColor=#95a5a6;\"><mxGeometry x=\"70\" y=\"80\" width=\"1\" height=\"620\" as=\"geometry\"/></mxCell><mxCell id=\"l2\" vertex=\"1\" parent=\"1\" style=\"strokeColor=#95a5a6;\"><mxGeometry x=\"190\" y=\"80\" width=\"1\" height=\"620\" as=\"geometry\"/></mxCell><mxCell id=\"l3\" vertex=\"1\" parent=\"1\" style=\"strokeColor=#95a5a6;\"><mxGeometry x=\"310\" y=\"80\" width=\"1\" height=\"620\" as=\"geometry\"/></mxCell><mxCell id=\"m1\" edge=\"1\" parent=\"1\" source=\"l1\" target=\"l2\" value=\"1. Submit\" style=\"endArrow=classic;\"><mxGeometry relative=\"1\" as=\"geometry\"><mxPoint x=\"70\" y=\"100\" as=\"sourcePoint\"/><mxPoint x=\"190\" y=\"100\" as=\"targetPoint\"/></mxGeometry></mxCell><mxCell id=\"m2\" edge=\"1\" parent=\"1\" source=\"l2\" target=\"l3\" value=\"2. Create\" style=\"endArrow=classic;\"><mxGeometry relative=\"1\" as=\"geometry\"><mxPoint x=\"190\" y=\"160\" as=\"sourcePoint\"/><mxPoint x=\"310\" y=\"160\" as=\"targetPoint\"/></mxGeometry></mxCell><mxCell id=\"m3\" edge=\"1\" parent=\"1\" source=\"l3\" target=\"l2\" value=\"3. Return\" style=\"endArrow=classic;\"><mxGeometry relative=\"1\" as=\"geometry\"><mxPoint x=\"310\" y=\"220\" as=\"sourcePoint\"/><mxPoint x=\"190\" y=\"220\" as=\"targetPoint\"/></mxGeometry></mxCell></root></mxGraphModel></diagram></mxfile>"
    );

    const document = new DOMParser().parseFromString(normalized, "application/xml");
    const m1 = document.querySelector("mxCell[id='m1']");
    const m2 = document.querySelector("mxCell[id='m2']");
    const m3 = document.querySelector("mxCell[id='m3']");
    const l1 = document.querySelector("mxCell[id='l1']");

    const m1Source = document.querySelector(`mxCell[id='${m1?.getAttribute("source")}'] mxGeometry`);
    const m1Target = document.querySelector(`mxCell[id='${m1?.getAttribute("target")}'] mxGeometry`);
    const m2Source = document.querySelector(`mxCell[id='${m2?.getAttribute("source")}'] mxGeometry`);
    const m3Source = document.querySelector(`mxCell[id='${m3?.getAttribute("source")}'] mxGeometry`);

    expect(m1?.getAttribute("source")).not.toBe("l1");
    expect(m1?.getAttribute("target")).not.toBe("l2");
    expect(Number(m1Source?.getAttribute("y"))).toBe(100);
    expect(Number(m1Target?.getAttribute("y"))).toBe(100);
    expect(Number(m2Source?.getAttribute("y"))).toBe(160);
    expect(Number(m3Source?.getAttribute("y"))).toBe(220);
    expect(l1?.getAttribute("style")).toContain("opacity=0");
    expect(l1?.getAttribute("style")).toContain("strokeOpacity=0");
  });

  it("turns collapsed self messages into explicit loop rows", () => {
    const normalized = normalizeAiDrawioXmlProposal(
      "<mxfile><diagram id=\"page-1\" name=\"Sequence\"><mxGraphModel pageHeight=\"500\"><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"p1\" value=\"Order\" vertex=\"1\" parent=\"1\" style=\"rounded=1;\"><mxGeometry x=\"80\" y=\"20\" width=\"120\" height=\"40\" as=\"geometry\"/></mxCell><mxCell id=\"p2\" value=\"Payment\" vertex=\"1\" parent=\"1\" style=\"rounded=1;\"><mxGeometry x=\"280\" y=\"20\" width=\"120\" height=\"40\" as=\"geometry\"/></mxCell><mxCell id=\"lp1\" vertex=\"1\" parent=\"1\" style=\"opacity=0;outlineConnect=0;\"><mxGeometry x=\"140\" y=\"360\" as=\"geometry\"/></mxCell><mxCell id=\"lp2\" vertex=\"1\" parent=\"1\" style=\"opacity=0;outlineConnect=0;\"><mxGeometry x=\"340\" y=\"360\" as=\"geometry\"/></mxCell><mxCell id=\"ll1\" edge=\"1\" parent=\"1\" source=\"p1\" target=\"lp1\" style=\"endArrow=none;dashed=1;\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell><mxCell id=\"ll2\" edge=\"1\" parent=\"1\" source=\"p2\" target=\"lp2\" style=\"endArrow=none;dashed=1;\"><mxGeometry relative=\"1\" as=\"geometry\"/></mxCell><mxCell id=\"m1\" edge=\"1\" parent=\"1\" source=\"p1\" target=\"p1\" value=\"1. Persist\" style=\"endArrow=classic;edgeStyle=loopEdgeStyle;loopStyle=horizontal;\"><mxGeometry relative=\"1\" as=\"geometry\"><mxPoint x=\"140\" y=\"100\" as=\"sourcePoint\"/></mxGeometry></mxCell><mxCell id=\"m2\" edge=\"1\" parent=\"1\" source=\"p1\" target=\"p2\" value=\"2. Notify\" style=\"endArrow=classic;\"><mxGeometry relative=\"1\" as=\"geometry\"><mxPoint y=\"160\" as=\"sourcePoint\"/></mxGeometry></mxCell></root></mxGraphModel></diagram></mxfile>"
    );

    const document = new DOMParser().parseFromString(normalized, "application/xml");
    const m1 = document.querySelector("mxCell[id='m1']");
    const sourceGeometry = document.querySelector(`mxCell[id='${m1?.getAttribute("source")}'] mxGeometry`);
    const targetGeometry = document.querySelector(`mxCell[id='${m1?.getAttribute("target")}'] mxGeometry`);
    const waypoints = Array.from(document.querySelectorAll("mxCell[id='m1'] Array[as='points'] mxPoint"));

    expect(m1?.getAttribute("source")).not.toBe("p1");
    expect(m1?.getAttribute("target")).not.toBe("p1");
    expect(Number(sourceGeometry?.getAttribute("y"))).toBe(100);
    expect(Number(targetGeometry?.getAttribute("y"))).toBe(126);
    expect(waypoints).toHaveLength(2);
  });
});

describe("ai-utils action helpers", () => {
  it("maps document presence to create or update", () => {
    expect(resolveAiAction("")).toBe("create");
    expect(resolveAiAction("flowchart TD\n  A --> B")).toBe("update");
  });

  it("prioritizes repair action over legacy merge inference", () => {
    expect(resolveAiAction("", { action: "repair" })).toBe("repair");
    expect(resolveAiAction("", { executionStage: "repair" })).toBe("repair");
  });

  it("builds mermaid request payloads with explicit action", () => {
    expect(
      buildAiRequestPayload({
        prompt: "Fix it",
        mode: "new",
        action: "repair",
        currentCode: "flowchart TD\n  A --> B",
        previousCode: "flowchart TD\n  INVALID",
        validationError: "Parse failed"
      })
    ).toEqual(
      expect.objectContaining({
        action: "repair",
        mergeMode: true,
        currentCode: "flowchart TD\n  A --> B",
        previousCode: "flowchart TD\n  INVALID",
        validationError: "Parse failed"
      })
    );
  });

  it("maps legacy merge mode to update for drawio and mindmap payloads", () => {
    expect(
      buildAiDrawioRequestPayload({
        prompt: "Adjust layout",
        mode: "merge",
        currentXml: "<mxfile></mxfile>"
      })
    ).toEqual(
      expect.objectContaining({
        action: "update",
        mergeMode: true
      })
    );

    expect(
      buildAiMindmapRequestPayload({
        prompt: "Expand topic",
        mode: "new",
        currentMarkdown: "# Root",
        action: "repair",
        validationError: "Invalid outline"
      })
    ).toEqual(
      expect.objectContaining({
        action: "repair",
        mergeMode: true,
        validationError: "Invalid outline"
      })
    );
  });
});
