# Target Field Click Capture Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace Page B bulk scanning with the same click-to-capture workflow used by Page A so target fields are added intentionally and are easier to map.

**Architecture:** Reuse the content-script extraction session for both source and target capture, but allow each mode to build a different field record and emit a different runtime message. Keep persistence in `chrome.storage.local` and continue using the existing mapping and paste pipeline once target fields are captured.

**Tech Stack:** Manifest V3, vanilla JavaScript, `chrome.storage.local`, Vitest, jsdom

---

### Task 1: Add failing tests for target click capture

**Files:**
- Modify: `tests/content-extract.test.js`
- Modify: `tests/popup-state.test.js`

**Step 1: Write the failing test**

- Add a content test that starts a target extraction session, clicks an input, and expects a target field record with `selector`, `controlType`, and `label`.
- Add a popup reducer test that deduplicates target fields when the same captured target key is seen again.

**Step 2: Run test to verify it fails**

Run: `vitest run --environment jsdom tests/content-extract.test.js tests/popup-state.test.js`

Expected: FAIL because target click extraction does not exist yet.

### Task 2: Implement target click extraction flow

**Files:**
- Modify: `content.js`
- Modify: `background.js`
- Modify: `popup.js`

**Step 1: Write minimal implementation**

- Generalize extraction sessions to support `source` and `target`
- Build target field records from clicked controls using existing selector/hint helpers
- Persist captured target fields in background storage
- Update popup/workspace state and status text to use click capture instead of page scan

**Step 2: Run tests to verify they pass**

Run: `vitest run --environment jsdom tests/content-extract.test.js tests/popup-state.test.js`

Expected: PASS

### Task 3: Update labels and controls in the popup/workspace UI

**Files:**
- Modify: `popup.html`
- Modify: `manager.html`
- Modify: `popup.js`

**Step 1: Write minimal implementation**

- Rename `Scan Page B` to click-capture wording
- Keep `Clear`/delete behavior intact
- Update empty-state and status text so B mirrors A

**Step 2: Verify behavior**

- Confirm the UI now instructs the user to click target fields on Page B
- Confirm target fields still feed the existing mapping dropdown and paste flow

This workspace is not a git repository, so there is no commit step here.
