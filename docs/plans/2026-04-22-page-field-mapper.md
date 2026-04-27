# Page Field Mapper Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a Manifest V3 Chrome extension that extracts visible text fields from page A, maps them to scanned form fields on page B, and pastes values into supported controls with reusable local templates.

**Architecture:** Use a no-build vanilla JavaScript extension with a popup UI, a background message bridge, a content script for extraction/scanning/filling, and small pure helper modules for storage, selector resilience, and mapping validation. Keep the UI workflow linear and keep DOM-specific logic inside content-side helpers so pure pieces can be unit-tested with jsdom.

**Tech Stack:** Manifest V3, HTML, CSS, vanilla JavaScript, `chrome.storage.local`, npm, Vitest, jsdom

---

## Before You Start

- The workspace is currently not a git repository.
- Commit steps below should be skipped unless `git init` has been run.
- Use `npm` unless the workspace already standardizes on another package manager.

### Task 1: Scaffold the extension project

**Files:**
- Create: `package.json`
- Create: `manifest.json`
- Create: `popup.html`
- Create: `popup.css`
- Create: `popup.js`
- Create: `background.js`
- Create: `content.js`
- Create: `lib/storage.js`
- Create: `lib/selectors.js`
- Create: `lib/mappers.js`
- Create: `tests/storage.test.js`
- Create: `tests/mappers.test.js`
- Create: `tests/selectors.test.js`

**Step 1: Write the failing tests**

```js
import { describe, expect, it } from "vitest";
import { normalizeTemplateName, validateMappingTemplate } from "../lib/mappers.js";

describe("normalizeTemplateName", () => {
  it("trims whitespace and keeps useful text", () => {
    expect(normalizeTemplateName("  Recruit A -> Form B  ")).toBe("Recruit A -> Form B");
  });
});

describe("validateMappingTemplate", () => {
  it("rejects mappings without a name", () => {
    const result = validateMappingTemplate({ name: "", sourceFields: [], mappings: [] });
    expect(result.valid).toBe(false);
  });
});
```

```js
import { describe, expect, it } from "vitest";
import { buildFieldSelector, isSupportedControl } from "../lib/selectors.js";

describe("isSupportedControl", () => {
  it("supports text inputs", () => {
    const el = document.createElement("input");
    el.type = "text";
    expect(isSupportedControl(el)).toBe(true);
  });
});

describe("buildFieldSelector", () => {
  it("prefers name-based selectors when available", () => {
    const el = document.createElement("input");
    el.name = "candidateName";
    expect(buildFieldSelector(el)).toContain("candidateName");
  });
});
```

```js
import { describe, expect, it, vi } from "vitest";
import { loadTemplates, saveTemplates } from "../lib/storage.js";

describe("saveTemplates", () => {
  it("writes templates under a stable key", async () => {
    const set = vi.fn().mockResolvedValue();
    global.chrome = {
      storage: {
        local: { set }
      }
    };
    await saveTemplates([{ id: "tpl_1" }]);
    expect(set).toHaveBeenCalledWith({ pageFieldMapperTemplates: [{ id: "tpl_1" }] });
  });
});

describe("loadTemplates", () => {
  it("returns an empty list when storage is empty", async () => {
    global.chrome = {
      storage: {
        local: { get: vi.fn().mockResolvedValue({}) }
      }
    };
    await expect(loadTemplates()).resolves.toEqual([]);
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `npm test`

Expected: FAIL because the project files and test runner are not wired yet.

**Step 3: Write the minimal implementation**

Create a minimal `package.json`:

```json
{
  "name": "page-field-mapper",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run"
  },
  "devDependencies": {
    "jsdom": "^26.0.0",
    "vitest": "^3.0.0"
  }
}
```

Create a minimal `manifest.json`:

```json
{
  "manifest_version": 3,
  "name": "Page Field Mapper",
  "version": "0.1.0",
  "description": "Extract fields from one page and paste them into another page.",
  "permissions": ["storage", "activeTab", "scripting", "tabs"],
  "host_permissions": ["<all_urls>"],
  "action": {
    "default_popup": "popup.html"
  },
  "background": {
    "service_worker": "background.js",
    "type": "module"
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["content.js"],
      "run_at": "document_idle"
    }
  ]
}
```

Add the first passing implementations for:

- `lib/storage.js`
- `lib/selectors.js`
- `lib/mappers.js`

Keep popup and runtime files as minimal placeholders that load without errors.

**Step 4: Run tests to verify they pass**

Run: `npm install && npm test`

Expected: PASS for `tests/storage.test.js`, `tests/mappers.test.js`, and `tests/selectors.test.js`

**Step 5: Commit**

```bash
git add package.json manifest.json popup.html popup.css popup.js background.js content.js lib tests
git commit -m "chore: scaffold page field mapper extension"
```

Skip this step if the workspace is still not a git repository.

### Task 2: Build template and session storage helpers

**Files:**
- Modify: `lib/storage.js`
- Modify: `lib/mappers.js`
- Create: `tests/storage.test.js`
- Create: `tests/mappers.test.js`

**Step 1: Write the failing tests**

```js
it("saves and loads extracted source fields", async () => {
  const memory = {};
  global.chrome = {
    storage: {
      local: {
        set: async (value) => Object.assign(memory, value),
        get: async (key) => ({ [key]: memory[key] })
      }
    }
  };

  const fields = [{ id: "src_1", name: "Name", value: "Alice" }];
  await saveCurrentSourceFields(fields);
  await expect(loadCurrentSourceFields()).resolves.toEqual(fields);
});

it("validates a template with source fields and mappings", () => {
  const result = validateMappingTemplate({
    name: "Template A",
    sourceFields: [{ id: "src_1", name: "Name", value: "Alice" }],
    mappings: [{ sourceFieldId: "src_1", targetFieldId: "tgt_1" }]
  });
  expect(result.valid).toBe(true);
});
```

**Step 2: Run tests to verify they fail**

Run: `npm test`

Expected: FAIL because the new helpers do not exist yet.

**Step 3: Write the minimal implementation**

Add stable keys and helpers:

- `loadTemplates`
- `saveTemplates`
- `loadCurrentSourceFields`
- `saveCurrentSourceFields`
- `loadCurrentMappings`
- `saveCurrentMappings`

Add validation helpers:

- `normalizeTemplateName`
- `createTemplateRecord`
- `validateMappingTemplate`

Keep the validation strict enough to reject blank names and malformed mappings.

**Step 4: Run tests to verify they pass**

Run: `npm test`

Expected: PASS for all storage and mapping validation tests.

**Step 5: Commit**

```bash
git add lib/storage.js lib/mappers.js tests/storage.test.js tests/mappers.test.js
git commit -m "feat: add template and session storage helpers"
```

Skip if no git repository exists.

### Task 3: Implement target control detection and selector resilience

**Files:**
- Modify: `lib/selectors.js`
- Create: `tests/selectors.test.js`

**Step 1: Write the failing tests**

```js
it("detects supported controls", () => {
  document.body.innerHTML = `
    <label for="fullName">Full Name</label>
    <input id="fullName" name="fullName" type="text" placeholder="Enter name" />
  `;
  const input = document.querySelector("input");
  expect(isSupportedControl(input)).toBe(true);
  expect(extractFieldHints(input).label).toBe("Full Name");
});

it("falls back to nearby text when no label exists", () => {
  document.body.innerHTML = `
    <div>
      <span>Phone</span>
      <input type="tel" />
    </div>
  `;
  const input = document.querySelector("input");
  expect(extractFieldHints(input).nearbyText).toContain("Phone");
});
```

**Step 2: Run tests to verify they fail**

Run: `npm test`

Expected: FAIL because hint extraction and control typing are incomplete.

**Step 3: Write the minimal implementation**

Add helpers to:

- identify supported controls
- normalize them into types like `text`, `textarea`, `select`, `checkbox`, `radio`, `date`, `searchable-select`
- build selectors using `name`, `id`, and fallback tag structure
- extract matching hints from labels, placeholders, names, aria labels, and nearby text

Keep these helpers pure where possible so they remain testable in jsdom.

**Step 4: Run tests to verify they pass**

Run: `npm test`

Expected: PASS for selector and hint extraction tests.

**Step 5: Commit**

```bash
git add lib/selectors.js tests/selectors.test.js
git commit -m "feat: add target control detection and selector hints"
```

Skip if no git repository exists.

### Task 4: Build content-side source extraction mode

**Files:**
- Modify: `content.js`
- Modify: `lib/selectors.js`
- Create: `tests/content-extract.test.js`

**Step 1: Write the failing tests**

```js
import { beginExtractionSession, endExtractionSession } from "../content.js";

it("captures visible text from a clicked element", () => {
  document.body.innerHTML = `<button> Alice Chen </button>`;
  beginExtractionSession();
  document.querySelector("button").click();
  expect(window.__lastExtractedField.value).toBe("Alice Chen");
  endExtractionSession();
});

it("does not save empty visible text", () => {
  document.body.innerHTML = `<div><span aria-hidden="true"></span></div>`;
  beginExtractionSession();
  document.querySelector("div").click();
  expect(window.__lastExtractedField).toBeUndefined();
  endExtractionSession();
});
```

**Step 2: Run tests to verify they fail**

Run: `npm test`

Expected: FAIL because extraction mode and test seams do not exist.

**Step 3: Write the minimal implementation**

Add content-side extraction support:

- enter extraction mode
- highlight hovered elements
- intercept clicks while active
- derive visible text
- derive a guessed field name
- send the extracted field to the popup or background via `chrome.runtime.sendMessage`

Keep test seams simple by extracting pure helpers for:

- visible text extraction
- field name guessing

**Step 4: Run tests to verify they pass**

Run: `npm test`

Expected: PASS for extraction helper tests and session lifecycle tests.

**Step 5: Commit**

```bash
git add content.js lib/selectors.js tests/content-extract.test.js
git commit -m "feat: add source page extraction mode"
```

Skip if no git repository exists.

### Task 5: Build target page scanning and fill primitives

**Files:**
- Modify: `content.js`
- Modify: `lib/selectors.js`
- Create: `tests/content-scan-fill.test.js`

**Step 1: Write the failing tests**

```js
import { scanTargetFields, fillFieldValue } from "../content.js";

it("scans fillable controls into normalized target field records", () => {
  document.body.innerHTML = `
    <label for="city">City</label>
    <input id="city" name="city" type="text" />
  `;
  const fields = scanTargetFields();
  expect(fields).toHaveLength(1);
  expect(fields[0].label).toBe("City");
});

it("fills text inputs and dispatches change events", () => {
  document.body.innerHTML = `<input name="city" type="text" />`;
  const input = document.querySelector("input");
  const changeSpy = vi.fn();
  input.addEventListener("change", changeSpy);
  fillFieldValue(input, { controlType: "text" }, "Shanghai");
  expect(input.value).toBe("Shanghai");
  expect(changeSpy).toHaveBeenCalled();
});
```

**Step 2: Run tests to verify they fail**

Run: `npm test`

Expected: FAIL because scanning and fill helpers are incomplete.

**Step 3: Write the minimal implementation**

Add content helpers to:

- scan supported target controls
- return normalized field records
- fill text inputs and textareas
- fill selects by option text first and option value second
- handle checkbox, radio, and date with guarded behavior
- return structured result objects instead of throwing

Do not implement advanced transform logic.

**Step 4: Run tests to verify they pass**

Run: `npm test`

Expected: PASS for scanning and fill helper tests.

**Step 5: Commit**

```bash
git add content.js lib/selectors.js tests/content-scan-fill.test.js
git commit -m "feat: add target scan and fill primitives"
```

Skip if no git repository exists.

### Task 6: Wire popup UI for extraction, scanning, and mapping

**Files:**
- Modify: `popup.html`
- Modify: `popup.css`
- Modify: `popup.js`
- Modify: `background.js`
- Create: `tests/popup-state.test.js`

**Step 1: Write the failing tests**

```js
import { createInitialPopupState, reducePopupState } from "../popup.js";

it("stores extracted fields in popup state", () => {
  const state = createInitialPopupState();
  const next = reducePopupState(state, {
    type: "sourceFieldCaptured",
    payload: { id: "src_1", name: "Name", value: "Alice" }
  });
  expect(next.sourceFields).toHaveLength(1);
});

it("creates a one-to-one mapping row", () => {
  const state = createInitialPopupState();
  const next = reducePopupState(state, {
    type: "mappingUpdated",
    payload: { sourceFieldId: "src_1", targetFieldId: "tgt_1" }
  });
  expect(next.mappings[0]).toEqual({ sourceFieldId: "src_1", targetFieldId: "tgt_1" });
});
```

**Step 2: Run tests to verify they fail**

Run: `npm test`

Expected: FAIL because popup state helpers are not defined.

**Step 3: Write the minimal implementation**

Add popup behavior for:

- loading stored templates
- starting extraction on the active tab
- receiving extracted fields
- scanning target fields on the active tab
- building one-to-one mappings in the UI
- saving a template
- selecting an existing template

Keep the state reducer pure enough to test outside the browser environment.

**Step 4: Run tests to verify they pass**

Run: `npm test`

Expected: PASS for popup state tests plus existing tests.

**Step 5: Commit**

```bash
git add popup.html popup.css popup.js background.js tests/popup-state.test.js
git commit -m "feat: add popup workflow for extraction and mapping"
```

Skip if no git repository exists.

### Task 7: Add end-to-end paste flow and result reporting

**Files:**
- Modify: `popup.js`
- Modify: `background.js`
- Modify: `content.js`
- Modify: `lib/mappers.js`
- Create: `tests/paste-results.test.js`

**Step 1: Write the failing tests**

```js
import { summarizePasteResults } from "../lib/mappers.js";

it("summarizes mixed fill results", () => {
  const summary = summarizePasteResults([
    { targetFieldId: "a", status: "success" },
    { targetFieldId: "b", status: "not-found" },
    { targetFieldId: "c", status: "unsupported" }
  ]);
  expect(summary.successCount).toBe(1);
  expect(summary.failureCount).toBe(2);
});
```

**Step 2: Run tests to verify they fail**

Run: `npm test`

Expected: FAIL because the result summarizer and paste orchestration are incomplete.

**Step 3: Write the minimal implementation**

Implement:

- popup action to trigger paste
- background relay to the active tab
- content-side loop that resolves target elements and fills them
- structured per-field status responses
- popup rendering of success and failure rows

Ensure unresolved mappings are reported cleanly rather than failing silently.

**Step 4: Run tests to verify they pass**

Run: `npm test`

Expected: PASS for paste result tests and existing suite.

**Step 5: Commit**

```bash
git add popup.js background.js content.js lib/mappers.js tests/paste-results.test.js
git commit -m "feat: add paste workflow and result reporting"
```

Skip if no git repository exists.

### Task 8: Manual QA and extension packaging polish

**Files:**
- Modify: `manifest.json`
- Modify: `popup.css`
- Modify: `popup.html`
- Create: `README.md`

**Step 1: Write the failing test or checklist**

Create a manual QA checklist in `README.md`:

```md
# Page Field Mapper

## Manual QA

- Load unpacked extension successfully
- Extract three fields from a source page
- Save a named template
- Scan a target page
- Map three fields
- Paste values and verify the result summary
```

**Step 2: Run the checklist to verify there are gaps**

Run:

1. `npm test`
2. Load the extension from `chrome://extensions`
3. Exercise the manual QA flow on two sample pages

Expected: Any gaps found during manual QA are noted and fixed before calling the work complete.

**Step 3: Write the minimal implementation**

Polish:

- popup empty states
- popup spacing and button hierarchy
- manifest metadata
- usage instructions in `README.md`

Do not introduce scope beyond the approved MVP.

**Step 4: Run verification**

Run:

1. `npm test`
2. Reload the unpacked extension in Chrome
3. Re-run the manual QA checklist

Expected: Tests pass and the manual QA checklist completes successfully for supported controls.

**Step 5: Commit**

```bash
git add manifest.json popup.html popup.css README.md
git commit -m "docs: add usage guide and polish extension UI"
```

Skip if no git repository exists.

## Verification Checklist

- `npm test` passes
- The extension loads as an unpacked MV3 extension
- Extraction mode highlights and captures visible text
- Templates persist across popup closes
- Target field scan lists supported controls
- One-to-one mappings can be saved and reloaded
- Paste fills supported controls and reports failures clearly

## Out-of-Scope Guardrails

- Do not add cloud sync
- Do not add auto-matching
- Do not add transformation rules
- Do not add a build tool unless a concrete blocker appears

## Workspace Note

This plan assumes work will be done in `/home/leoal/project/tools`. Because the directory is not currently a git repository, commit commands are documented but should be skipped until git is initialized.
