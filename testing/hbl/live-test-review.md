# HBL material receipt: live test review

Source: HBL Purchase SOP 01 Rev.8 A, PDF pages 10–11, material receipt and
acceptance/rejection section: https://hbl.in/purchase-manual-sop.pdf.
This is a focused excerpt, not a test of the entire 29-page manual.

The saved analysis was generated with ChatGPT model gpt-6-luna and has 12 states,
12 transitions, and 40 findings. Findings include 24 semantic-review notices,
11 assumptions, two missing branches, two dead ends, and one unstated actor.
These are system findings, not an independent accuracy score.

Five independent canvas API queries returned HTTP 200:

| Request | Returned visual types | Result |
| --- | --- | --- |
| Plain-language summary without a diagram | none | Matched the requested display. |
| Workflow for receipt, inspection, acceptance and rejection | workflow | Matched the requested display. |
| Mindmap of departments and responsibilities | mindmap | Matched the requested display. |
| What happens on failed inspection, with sentence IDs | none | Produced an answer with IDs. |
| Both workflow and mindmap | workflow, mindmap | Returned both types. |

The answers correctly describe separate storage of rejected material, potential
rework or replacement, and the SCAR process. However, the failed-inspection answer
states that QC forwards the rejection report; the excerpt does not explicitly name
who forwards that report. Treat that actor attribution as unsupported. The workflow
response itself warns that some ordering is inferred.

The PDF extractor preserved hard line wraps and the preprocessing stage treats
each newline as a sentence boundary, so many ledger entries are sentence fragments
rather than complete sentences. Evidence review consequently requires looking at
adjacent IDs. Page headers are also included. This is a real traceability limitation.
The original text and the exact API responses are saved in live-analysis.json and
live-queries.json; no claim is made that the generated graph is semantically verified.
These queries exercised the backend API and visual selection; they were not a
browser-level rendering test of the actual live diagrams.
