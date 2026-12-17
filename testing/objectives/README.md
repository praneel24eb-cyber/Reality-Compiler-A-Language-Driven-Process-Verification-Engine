# Objectives-alignment verification

These artifacts record real local API requests through the user's connected
ChatGPT model (`gpt-6-luna`) on 12 November 2026. They include failures as well as
successful runs; filenames ending in `final` indicate later attempts, not a claim
that every request succeeded. Inspect the HTTP status and body in each artifact.

- `hbl-multipass.json`: first successful two-pass analysis of the public HBL
  material-receipt excerpt. Twelve states, twelve transitions, seventeen source
  passages with exact offsets. The AI review corrected an unsupported actor and
  raised four source-review issues. A mandatory-step rule was too broad; this led
  to requiring a specific target for source-derived rules.
- `benchmark-*.json`: initial three-case plain-LLM versus reviewed-pipeline results.
  The reviewed pipeline over-modeled an undefined rejection route and over-reported
  some defects. The reports are preserved instead of overwritten.
- `benchmark-missing_rejection-final.json`: after instructions prohibited placeholder
  states for undefined paths, all five measured categories scored precision/recall
  1.0 for the reviewed pipeline on this single case. This is a tuning case, not a
  held-out estimate or proof of general improvement.
- `guided-live*.json` and `hbl-multipass-final.json`: intermediate live attempts
  exposed invalid rule references. Those failures drove exact-name resolution and
  explicit unresolved-requirement findings, rather than silently losing requirements.
- `version-simulation-live.json`: corrected the first HBL rule to target production,
  saved a separate version, and removed the required step in a scenario. Both APIs
  returned 201, and the original snapshot was unchanged.
- `guided-verified.json`: final guided compilation returned 200 with five states,
  five transitions, and an explicit review-before-order rule. No unresolved
  mandatory requirements remained in that run.
- `guided-visuals-verified.json`: follow-up chat returned 200 with both workflow and
  mindmap visual payloads.
- `hbl-verified.json`: final HBL compilation returned 201 with fourteen states,
  thirteen transitions, exact source spans, and the stocking prerequisite scoped
  specifically to issuing for production. No unresolved requirements remained.
- `ui-smoke.json`: six pages rendered via Streamlit AppTest against the local API
  without exceptions, error elements, or JSON blocks. This is not a browser-level
  visual inspection of the canvas.
- `ui-final.json`: Builder, Explorer and Verification pages passed again using the
  final generated guided workflow in the running backend.

The automated suite has 90 passing tests, including exact spans, extraction review,
invalid-evidence rejection, rule scope, bounded correction, unresolved requirements,
trapped-cycle witnesses, immutable versions, idempotent drafts, database migration,
benchmark isolation, and UI page logic. Ruff and mypy passed. A temporary-folder
permission issue during one verification attempt was resolved by running tests
with a fresh project-local temporary directory; no application failure was hidden.

See `docs/objectives-and-methodology.md` for scope and metric limitations. Local Git
was initialized and exclusions for `.local/` and the database were verified. No
GitHub repository was created or published, and no commit was fabricated.
