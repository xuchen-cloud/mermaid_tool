import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

async function main() {
  const rootDir = process.cwd();
  const sampleDir = path.resolve(rootDir, "samples", "drawio-regression");
  const outDir = resolveOutDir(rootDir, process.argv.slice(2));

  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  let sampleFiles = [];
  try {
    sampleFiles = (await readdir(sampleDir))
      .filter((file) => file.endsWith(".json"))
      .sort();
  } catch {
    sampleFiles = [];
  }

  if (sampleFiles.length === 0) {
    const emptySummary = {
      generatedAt: new Date().toISOString(),
      samples: [],
      note: `No draw.io regression samples found in ${sampleDir}`
    };
    await writeFile(path.join(outDir, "summary.json"), `${JSON.stringify(emptySummary, null, 2)}\n`, "utf8");
    await writeFile(path.join(outDir, "summary.md"), "# Draw.io Regression Summary\n\nNo samples found.\n", "utf8");
    console.log(emptySummary.note);
    console.log(`Artifacts written to ${outDir}`);
    return;
  }

  const summary = [];
  let issueCount = 0;

  for (const sampleFile of sampleFiles) {
    const raw = await readFile(path.join(sampleDir, sampleFile), "utf8");
    const sample = JSON.parse(raw);
    const metrics = evaluateSample(sampleFile, sample);
    summary.push(metrics);
    issueCount += metrics.issues.length;
    console.log(
      `${sampleFile}: status=${metrics.status}, toolProtocol=${metrics.usesToolProtocol}, complete=${metrics.completeDocument}, tools=${metrics.toolNames.join(",") || "-"}`
    );
  }

  await writeFile(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  await writeFile(path.join(outDir, "summary.md"), renderMarkdown(summary), "utf8");

  console.log(`\nArtifacts written to ${outDir}`);
  if (issueCount > 0) {
    console.error(`Regression expectations failed: ${issueCount} issue(s) detected.`);
    process.exitCode = 1;
  }
}

function resolveOutDir(rootDir, args) {
  const outDirFlag = args.find((arg) => arg.startsWith("--out-dir="));

  if (outDirFlag) {
    return path.resolve(rootDir, outDirFlag.slice("--out-dir=".length));
  }

  return path.resolve(rootDir, "artifacts", "drawio-regression");
}

function evaluateSample(sampleFile, sample) {
  const rawResponse = String(sample.rawResponse ?? sample.response ?? "").trim();
  const toolCalls = parseToolCalls(rawResponse);
  const toolNames = toolCalls.map((call) => call.tool);
  const xml = extractXml(rawResponse, toolCalls);
  const completeDocument = looksLikeCompleteDrawioDocument(xml);
  const usesToolProtocol = toolCalls.length > 0;
  const expect = sample.expect ?? {};
  const issues = [];
  const notes = [];

  if (expect.completeDocument === true && !completeDocument) {
    issues.push("missing-complete-document");
  }

  if (expect.toolProtocol === true && !usesToolProtocol) {
    issues.push("tool-protocol-not-used");
  }

  if (Array.isArray(expect.toolNames) && expect.toolNames.length) {
    const missingTools = expect.toolNames.filter((toolName) => !toolNames.includes(toolName));
    if (missingTools.length) {
      issues.push(`missing-tools:${missingTools.join(",")}`);
    }
  }

  if (Array.isArray(expect.contains) && expect.contains.length) {
    const missingTokens = expect.contains.filter((token) => !xml.includes(token) && !rawResponse.includes(token));
    if (missingTokens.length) {
      issues.push(`missing-tokens:${missingTokens.join(",")}`);
    }
  }

  if (usesToolProtocol) {
    notes.push("tool-protocol");
  }
  if (completeDocument) {
    notes.push("complete-mxfile");
  }

  return {
    sample: sampleFile,
    name: sample.name ?? path.basename(sampleFile, ".json"),
    stage: sample.stage ?? "generate",
    status: issues.length === 0 ? "PASS" : "FAIL",
    usesToolProtocol,
    completeDocument,
    toolNames,
    xmlChars: xml.length,
    notes,
    issues
  };
}

function parseToolCalls(rawResponse) {
  const candidate = extractJsonCandidate(rawResponse);
  if (!candidate) {
    return [];
  }

  try {
    const value = JSON.parse(candidate);
    if (Array.isArray(value?.toolCalls)) {
      return value.toolCalls.flatMap(normalizeToolCall).filter(Boolean);
    }
    if (Array.isArray(value?.calls)) {
      return value.calls.flatMap(normalizeToolCall).filter(Boolean);
    }
    return normalizeToolCall(value) ? [normalizeToolCall(value)] : [];
  } catch {
    return [];
  }
}

function normalizeToolCall(value) {
  if (!value || typeof value !== "object") {
    return null;
  }

  const tool = String(value.tool ?? value.toolName ?? value.name ?? "").trim();
  if (!tool) {
    return null;
  }

  const argumentsValue = value.arguments && typeof value.arguments === "object"
    ? value.arguments
    : Object.fromEntries(
        Object.entries(value).filter(([key]) => !["tool", "toolName", "name", "reason", "toolCalls", "calls"].includes(key))
      );

  return {
    tool,
    arguments: argumentsValue
  };
}

function extractJsonCandidate(rawResponse) {
  const text = String(rawResponse ?? "").trim();
  if (!text) {
    return "";
  }

  if (text.startsWith("```")) {
    const fenced = text.split("```");
    if (fenced.length >= 3) {
      return fenced[1]
        .split(/\r?\n/)
        .filter((line, index) => !(index === 0 && /^json$/iu.test(line.trim())))
        .join("\n")
        .trim();
    }
  }

  if (text.startsWith("{") || text.startsWith("[")) {
    return text;
  }

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return "";
  }
  return text.slice(start, end + 1);
}

function extractXml(rawResponse, toolCalls) {
  for (const toolCall of toolCalls) {
    const xml = sanitizeXml(toolCall.arguments?.xml ?? toolCall.arguments?.drawioXml ?? toolCall.arguments?.diagramXml ?? "");
    if (xml) {
      return xml;
    }
  }

  return sanitizeXml(rawResponse);
}

function sanitizeXml(value) {
  const text = String(value ?? "").trim();
  const start = text.indexOf("<mxfile");
  const end = text.lastIndexOf("</mxfile>");
  if (start < 0 || end <= start) {
    return "";
  }
  return text.slice(start, end + "</mxfile>".length).trim();
}

function looksLikeCompleteDrawioDocument(value) {
  const text = String(value ?? "").trim();
  return text.startsWith("<mxfile") && text.endsWith("</mxfile>");
}

function renderMarkdown(summary) {
  const lines = [
    "# Draw.io Regression Summary",
    "",
    "| Sample | Status | Stage | Tool Protocol | Complete XML | Tools | Notes | Issues |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |"
  ];

  for (const item of summary) {
    lines.push(
      `| ${item.sample} | ${item.status} | ${item.stage} | ${item.usesToolProtocol ? "yes" : "no"} | ${item.completeDocument ? "yes" : "no"} | ${item.toolNames.join(", ") || "-"} | ${item.notes.join(", ") || "-"} | ${item.issues.join(", ") || "-"} |`
    );
  }

  lines.push("");
  return `${lines.join("\n")}\n`;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
