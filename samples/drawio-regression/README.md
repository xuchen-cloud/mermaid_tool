# Draw.io Regression Samples

Add `.json` files here to build a lightweight draw.io regression corpus.

Recommended sample shape:

```json
{
  "name": "aws-new-diagram",
  "stage": "generate",
  "prompt": "Draw an AWS architecture with API Gateway and Lambda",
  "rawResponse": "{\"tool\":\"replace_diagram_xml\",\"xml\":\"<mxfile ...</mxfile>\"}",
  "expect": {
    "completeDocument": true,
    "toolProtocol": true,
    "toolNames": ["replace_diagram_xml"],
    "contains": ["<mxfile", "Lambda"]
  }
}
```

Run `npm run regression:drawio` to generate `artifacts/drawio-regression/summary.json` and `summary.md`.
