# CLAUDE.md

Hackathon project for **Hack jak Brno 2026** (healthcare, 27–29 Nov 2026). Speed matters more than
polish, but the demo must work end to end.

## Verify UI changes in the browser

Use your browser/preview tools (in T3 Code: the built-in preview); nobody reads the code, so this check
is the review.

1. Start the app (`docker compose up`, or `dotnet run` + `npm run dev` in `web/`) on your worktree's port.
2. Click through what you changed, plus the home page, so you notice if you broke something else.
3. Check the browser console and the server output. Any error, blank page or stuck loader means you are
   not done.
4. Close the tab and stop the processes you started.

For API-only changes, calling the endpoint with curl is enough.

## Final report: proof, not code

The team does not read the code; your final message must **show** the work is done.

- **Screenshots** embedded inline as `![what it shows](/absolute/path.png)`: one per changed screen or
  state, with real data, not an empty state.
- **A recording for flows** (form submit, multi-step flow) via `preview_recording_start` /
  `preview_recording_stop`.
- **API changes:** the curl command and the relevant part of the response.
- **Checks**, one line: `dotnet build ✅ · dotnet test ✅ · npm run build ✅ · lint ✅ · console: no errors`.
- **What is not done or not verified**, stated plainly. Never claim something works that you did not see
  working.

Keep the prose short: what changed for the user, then the proof. No code or diffs unless asked.
