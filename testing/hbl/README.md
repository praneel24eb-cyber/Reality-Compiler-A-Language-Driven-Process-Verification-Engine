# HBL public SOP test

Source: https://hbl.in/purchase-manual-sop.pdf
Downloaded on 2026-11-12. Original PDF: purchase-manual-sop.pdf.
Document cover identifies Purchase SOP 01, Rev.8 A, reviewed February 2025.
Its scheduled review date is February 2026; current company adoption is not verified.

The original PDF has been downloaded to this directory. A selected material receipt
and acceptance/rejection section has been extracted from PDF pages 10–11 into
material-receipt.txt; it has not yet been compiled into Reality Compiler. The UI
now accepts text-based PDF uploads and selected pages for review before analysis.

Basic end-to-end test queries, once authentication and ingestion are available:

1. Summarize this SOP in plain language, without a diagram.
2. Show the workflow for receiving, inspecting, accepting or rejecting material.
3. Create a mindmap of the departments and their responsibilities.
4. What happens if material fails inspection? Cite the source sentences.
5. Show both the workflow and a mindmap of its main concepts on the canvas.

Expected checks: factual answers follow the original source, graph edges reflect
the extracted workflow, conceptual maps are labeled, both diagrams coexist,
and saved source/analysis are unchanged by questions.

The previous attempt used an unconfigured hosted adapter. ChatGPT-plan OAuth is now
implemented but still requires the user's sign-in, plan authorization and selection
of an available model. No alternate provider or synthetic response was substituted.

See test-results.json for the actual API responses. An authentication failure is
not a successful extraction or a successful test of AI visualization selection.
