# Page Field Mapper Sidebar Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the popup/workspace-first UX with an in-page right sidebar that opens on the current tab, supports `提取 A` and `映射 B` modes, and keeps extraction and mapping actions bound to the actual business page.

**Architecture:** Move the primary UI into the content runtime script so it renders inside the current page and can operate directly on that page's DOM. Use the background service worker only for action-click entry and shared storage relay. Keep shared state in `chrome.storage.local` and page-specific scan state inside the content runtime.

**Tech Stack:** Manifest V3, vanilla JavaScript, HTML, CSS, `chrome.storage.local`, Vitest, jsdom

---

### Task 1: Switch the extension entry from popup to action-click sidebar toggle

**Files:**
- Modify: `manifest.json`
- Modify: `background.js`
- Test: `tests/background-sidebar.test.js`
- Test: `tests/popup-messaging.test.js`

**Step 1: Write the failing test**

```js
import { describe, expect, it, vi } from "vitest";
import { handleActionClick } from "../background.js";

describe("handleActionClick", () => {
  it("sends a sidebar toggle message to the active tab", async () => {
    const chromeApi = {
      tabs: { sendMessage: vi.fn().mockResolvedValue({ ok: true }) },
      scripting: { executeScript: vi.fn() }
    };

    await handleActionClick({ id: 123, url: "https://example.com" }, chromeApi);

    expect(chromeApi.tabs.sendMessage).toHaveBeenCalledWith(123, {
      type: "page-field-mapper/toggle-sidebar"
    });
  });
});
```

**Step 2: Run test to verify it fails**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/background-sidebar.test.js`

Expected: FAIL because the sidebar action handler does not exist yet.

**Step 3: Write minimal implementation**

- remove `default_popup` from `manifest.json`
- add `chrome.action.onClicked`
- implement `handleActionClick`
- reuse message bootstrap behavior when the content receiver is missing

**Step 4: Run test to verify it passes**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/background-sidebar.test.js tests/popup-messaging.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add manifest.json background.js tests/background-sidebar.test.js tests/popup-messaging.test.js
git commit -m "feat: toggle in-page sidebar from action click"
```

Skip if git is still not initialized.

### Task 2: Build sidebar shell and toggle behavior inside the content runtime

**Files:**
- Modify: `content.runtime.js`
- Test: `tests/content-runtime.test.js`

**Step 1: Write the failing test**

```js
it("contains a sidebar root and mode tabs", () => {
  const source = readRuntimeSource();
  expect(source.includes("data-pfm-sidebar")).toBe(true);
  expect(source.includes("提取 A")).toBe(true);
  expect(source.includes("映射 B")).toBe(true);
});
```

**Step 2: Run test to verify it fails**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/content-runtime.test.js`

Expected: FAIL because the runtime does not render a sidebar yet.

**Step 3: Write minimal implementation**

- create sidebar root node
- implement open, close, and toggle
- render mode tabs and page summary
- keep the extraction overlay helper separate from the sidebar shell

**Step 4: Run test to verify it passes**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/content-runtime.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add content.runtime.js tests/content-runtime.test.js
git commit -m "feat: add in-page sidebar shell"
```

Skip if git is still not initialized.

### Task 3: Move A-page source field management into the sidebar

**Files:**
- Modify: `content.runtime.js`
- Modify: `background.js`
- Test: `tests/content-extract.test.js`

**Step 1: Write the failing test**

```js
it("keeps extracted fields visible in the sidebar helper list", () => {
  const source = readRuntimeSource();
  expect(source.includes("data-pfm-sidebar-source-list")).toBe(true);
});
```

**Step 2: Run test to verify it fails**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/content-extract.test.js tests/content-runtime.test.js`

Expected: FAIL because the sidebar source field list is not rendered yet.

**Step 3: Write minimal implementation**

- render extracted fields in the sidebar
- support rename and delete in the sidebar
- keep stable source-key replacement behavior
- persist updates into storage

**Step 4: Run test to verify it passes**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/content-extract.test.js tests/content-runtime.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add content.runtime.js background.js tests/content-extract.test.js tests/content-runtime.test.js
git commit -m "feat: manage extracted fields in the sidebar"
```

Skip if git is still not initialized.

### Task 4: Move B-page scanning, target field deletion, and mapping into the sidebar

**Files:**
- Modify: `content.runtime.js`
- Modify: `lib/selectors.js`
- Test: `tests/content-scan-fill.test.js`
- Test: `tests/selectors.test.js`

**Step 1: Write the failing test**

```js
it("contains a sidebar target field list and mapping area", () => {
  const source = readRuntimeSource();
  expect(source.includes("data-pfm-sidebar-target-list")).toBe(true);
  expect(source.includes("data-pfm-sidebar-mappings")).toBe(true);
});
```

**Step 2: Run test to verify it fails**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/content-runtime.test.js`

Expected: FAIL because the sidebar target area is not rendered yet.

**Step 3: Write minimal implementation**

- render current-page target fields in `映射 B`
- support delete of scanned target fields
- render source-to-target mapping selectors
- use existing row-label-first field identification

**Step 4: Run test to verify it passes**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/selectors.test.js tests/content-scan-fill.test.js tests/content-runtime.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add content.runtime.js lib/selectors.js tests/selectors.test.js tests/content-scan-fill.test.js tests/content-runtime.test.js
git commit -m "feat: add sidebar mapping workflow"
```

Skip if git is still not initialized.

### Task 5: Add sidebar paste results and retire popup/workspace from the primary flow

**Files:**
- Modify: `content.runtime.js`
- Modify: `popup.html`
- Modify: `popup.js`
- Modify: `manager.html`
- Test: `tests/paste-results.test.js`

**Step 1: Write the failing test**

```js
it("contains a sidebar results area", () => {
  const source = readRuntimeSource();
  expect(source.includes("data-pfm-sidebar-results")).toBe(true);
});
```

**Step 2: Run test to verify it fails**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test tests/content-runtime.test.js`

Expected: FAIL because sidebar results are not wired yet.

**Step 3: Write minimal implementation**

- render paste results inside the sidebar
- downgrade popup to a minimal compatibility surface or entry note
- mark the workspace page as deprecated instead of primary

**Step 4: Run test to verify it passes**

Run: `PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test`

Expected: PASS

**Step 5: Commit**

```bash
git add content.runtime.js popup.html popup.js manager.html tests/paste-results.test.js tests/content-runtime.test.js
git commit -m "feat: complete sidebar-first flow"
```

Skip if git is still not initialized.

## Verification Checklist

- Clicking the extension icon toggles the current page sidebar
- `提取 A` works without leaving the page
- Extracted fields stay visible and editable in the sidebar
- `映射 B` scans the current page and labels fields correctly
- Unwanted source and target fields can be deleted individually
- Pasting works from the sidebar and shows results in the sidebar
- The workspace page is no longer required for the normal workflow

## Workspace Note

This plan assumes work continues in `/home/leoal/project/tools`. Because the directory is still not a git repository, commit steps are documented but should be skipped unless git is initialized first.
