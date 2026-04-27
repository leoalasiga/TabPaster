# Page Field Mapper Chrome Extension Design

**Date:** 2026-04-22

## Goal

Build a Chrome extension that lets a user extract visible text fields from page A, then open page B, map those source fields to target form controls, and paste the values into page B with one click.

## Product Scope

### In scope for MVP

- Extract visible text from clicked elements on a source page
- Auto-suggest a field name and allow manual rename
- Save multiple reusable templates across different websites
- Scan a target page for common form controls
- Map source fields to target fields with one-to-one mapping
- Fill target fields with one-click paste
- Show a clear success and failure summary after filling

### Out of scope for MVP

- Auto-matching source and target fields
- Multi-field transforms or formatting rules
- Rich text editor support
- Deep support for highly customized enterprise widgets
- Cloud sync or team sharing

## Primary User Workflow

### 1. Extract on page A

The user opens the popup and clicks `Start Extracting`.

The content script enters selection mode. When the user clicks an element on the page:

- the extension reads its visible text
- guesses a field name from nearby labels or the clicked text
- lets the user review and rename the field in the popup
- stores the field in the current source set

The user repeats this until the needed fields are collected.

### 2. Save or choose a template

The popup lets the user:

- create a new template
- reuse an existing template shell
- rename the current source set
- save the final mapping template for future use

Templates are reusable across websites and selected manually by the user.

### 3. Scan page B

On the target page, the user opens the popup and chooses a template or starts a new mapping session.

The extension scans the page and lists fillable controls such as:

- text-like inputs
- textareas
- selects
- checkboxes
- radio groups
- date inputs
- searchable dropdowns that behave like editable selects

Each scanned target field gets a human-readable label inferred from:

- associated `label` text
- `placeholder`
- `name`
- `aria-label`
- nearby text nodes

### 4. Map fields

The popup shows source fields on one side and scanned target fields on the other.

The user creates one-to-one mappings by selecting which source field fills which target field.

### 5. Paste to page B

The user clicks `Paste`.

The extension fills mapped fields and dispatches the DOM events that most web apps expect, then returns a result summary that lists:

- filled successfully
- not found
- unsupported control behavior
- matching failure for select-like controls

## Interaction Model

## Popup UI

The MVP uses a toolbar popup opened from the Chrome extension icon.

The popup contains four logical areas:

### Header

- current page title
- current mode
- active template name

### Source fields panel

- extracted fields list
- edit field name
- delete field
- start extraction

### Target fields panel

- scan target page
- scanned field list
- target control type badges

### Mapping and actions

- source-to-target mapping rows
- save template
- load template
- paste values
- result summary

## Architecture

The extension uses a standard Manifest V3 structure with a small set of focused modules.

### Runtime pieces

- `popup.html`, `popup.css`, `popup.js`
  - user interface
  - template management
  - mapping workflow
- `background.js`
  - message routing
  - tab awareness
  - shared coordination between popup and content script
- `content.js`
  - extraction mode overlay behavior
  - target page scanning
  - field filling
- `lib/storage.js`
  - persistence helpers around `chrome.storage.local`
- `lib/selectors.js`
  - selector generation and resilient fallback matching
- `lib/mappers.js`
  - data normalization and template validation

## Data Model

### Extracted source field

```json
{
  "id": "src_123",
  "name": "Candidate Name",
  "value": "Alice Chen",
  "sourceUrl": "https://site-a.example/profile/1",
  "sourceTitle": "Candidate Detail",
  "capturedAt": "2026-04-22T09:00:00.000Z"
}
```

### Scanned target field

```json
{
  "id": "tgt_456",
  "label": "Applicant Name",
  "controlType": "text",
  "selector": "form input[name='applicantName']",
  "hints": {
    "name": "applicantName",
    "placeholder": "Enter applicant name",
    "ariaLabel": "",
    "nearbyText": "Applicant Name"
  }
}
```

### Mapping template

```json
{
  "id": "tpl_001",
  "name": "Recruit Site A -> HR Form B",
  "sourceFields": [],
  "mappings": [
    {
      "sourceFieldId": "src_123",
      "targetFieldId": "tgt_456"
    }
  ],
  "targetPageSignature": {
    "hostname": "hr.example.com",
    "pathname": "/candidate/new",
    "titleKeywords": ["New Candidate", "HR"]
  },
  "updatedAt": "2026-04-22T09:30:00.000Z"
}
```

## Field Detection and Matching Strategy

## Source extraction

The source extractor reads visible text only for MVP.

Priority order:

1. direct visible text content of the clicked node
2. visible text from a close child node if the clicked node is just a wrapper
3. fail with a message if no meaningful visible text is found

## Target field scanning

The scanner finds supported controls and assigns each a stable record.

For each control, it stores:

- a primary CSS selector
- normalized control type
- human-readable label
- fallback hints used if the selector no longer matches later

## Target field re-identification

When pasting:

1. try the saved selector
2. if not found, scan the page again
3. find the best candidate using fallback hints such as name, placeholder, aria-label, nearby label text, and control type
4. if confidence is too low, mark the field as unresolved instead of filling the wrong control

## Filling Rules

### Text-like inputs

Supports `text`, `email`, `tel`, `number`, and `search`.

Behavior:

- set `value`
- dispatch `input`
- dispatch `change`

### Textarea

Behavior:

- set `value`
- dispatch `input`
- dispatch `change`

### Select

Behavior:

- try matching an option by displayed text
- if not found, try matching by option value
- dispatch `input`
- dispatch `change`

### Date input

Behavior:

- write only when the source value already looks like a valid date format the control accepts
- otherwise mark as unsupported for manual handling

### Checkbox

Behavior:

- support only obvious boolean values such as `true`, `false`, `yes`, `no`, `checked`, `unchecked`
- otherwise leave unresolved

### Radio

Behavior:

- try matching the source text against radio option labels
- if no strong match exists, leave unresolved

### Searchable dropdown

Behavior:

- support the common pattern where the control opens, accepts text input, and shows options
- choose only a full text match
- if the widget is too custom, return a failure result instead of guessing

## Error Handling

The popup should always explain what happened.

### Extraction failures

- `No visible text found`
- `Selection canceled`

### Scanning failures

- `No supported target fields found on this page`

### Mapping failures

- `Saved target field no longer matches this page`
- `Template does not apply cleanly to current page`

### Paste failures

- `Target field not found`
- `Unsupported control behavior`
- `No matching option found`
- `Date format not supported`

### Paste success summary

The user sees total counts and per-field status rows so it is easy to fix only the remaining fields manually.

## Permissions

The MVP should request only the permissions needed for a cross-site tool.

- `storage`
- `activeTab`
- `scripting`
- `tabs`
- `host_permissions: ["<all_urls>"]`

`<all_urls>` is acceptable for MVP because the extension must work across unrelated websites chosen by the user.

## Suggested File Structure

```text
manifest.json
popup.html
popup.css
popup.js
background.js
content.js
lib/storage.js
lib/selectors.js
lib/mappers.js
assets/
```

## Tech Choices

- Manifest V3
- Plain HTML/CSS/JavaScript for the popup
- No build step for the MVP
- `chrome.storage.local` for persistence
- Small pure utility modules for testability

## Risks and Mitigations

### Risk: target page DOM changes

Mitigation:

- save both selectors and semantic hints
- re-scan and re-match before failing

### Risk: custom enterprise components

Mitigation:

- support only the common patterns in MVP
- show explicit failure states instead of silent misfills

### Risk: popup UI gets crowded

Mitigation:

- keep the workflow linear
- separate extract, scan, map, and paste states visually

## Acceptance Criteria

- A user can extract at least three visible-text fields from page A
- A user can save a named template locally
- A user can open page B and scan fillable controls
- A user can map at least three source fields to target controls
- A user can click paste and see matching values appear in supported controls
- A user can reuse the same template later on the same target page family

## Workspace Note

The current workspace at `/home/leoal/project/tools` is not a git repository, so this design document cannot be committed yet. If git is initialized later, this file should be committed together with the implementation plan.
