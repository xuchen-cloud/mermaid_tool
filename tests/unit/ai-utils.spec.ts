import { normalizeAiDrawioXmlProposal } from "@/ai-utils.js";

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
});
