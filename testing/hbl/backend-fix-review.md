# Backend regression review — 2026-11-12

## Reproduced causes

- The running API was healthy and ChatGPT was connected, but no model was selected.
  Selecting the advertised `gpt-6-luna` model immediately restored a successful
  material-receipt summary request.
- One saved purchase analysis contained two states and zero transitions. Its source
  contained cover/index material; its own findings said detailed procedure steps
  were unavailable. The lab offered transition operations anyway, then displayed
  only “No eligible elements.” No transition data was deleted or fabricated.

## Changes

- Resolve an available model on the first AI request and when loading the catalog.
  Remember explicit model preferences per registration, revalidate against the
  current account catalog, and distinguish connection readiness from sign-in.
- Return actionable API errors for missing authorization, access denial, usage
  limits, transport failures, timeouts, and malformed responses. The UI displays
  these messages instead of replacing them with a generic configuration error.
- Add retry for the failed question, preserving diagrams and preventing duplicate
  submissions when the canvas replays its last component event.
- Include step and transition counts in saved-workflow labels; offer only simulation
  operations with targets. Explain transition-free analyses and link to input.
- Warn after saving an analysis without transitions. Preserve incomplete snapshots
  for review and keep scenario changes separate from the original.

## Verification

- 75 automated tests passed; Ruff and mypy passed.
- Live checks before the service restart: material-receipt summary returned 200;
  combined graph/mindmap request returned 200 with both visual types; removal of a
  transition returned 201, reduced transitions from 17 to 16, and left the original
  unchanged. See `backend-regression.json`.
- After restart, health returned 200 and a request without sign-in returned the
  expected 401 with a reconnect instruction. Saved analyses remained available.
- Six Streamlit pages passed AppTest against the running API without exceptions,
  error elements, or JSON blocks. See `ui-regression.json`. This verifies page logic,
  not browser-level canvas rendering; browser control was unavailable in this chat.
- After the user reconnected, the updated service returned 200 for a combined
  workflow/mindmap request: the saved workflow had 17 nodes and 17 edges; the
  mindmap had 7 nodes and 6 edges. Model readiness was confirmed. OAuth tokens
  remain in backend memory and are cleared on restart, as before.

Provider stream handling follows the official Responses streaming guidance:
https://developers.openai.com/api/docs/guides/streaming-responses
