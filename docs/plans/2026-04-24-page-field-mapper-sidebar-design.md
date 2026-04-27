# Page Field Mapper Sidebar Design

**Date:** 2026-04-24

## Goal

Replace the current popup and workspace-first workflow with a page-attached right sidebar that opens on the current business page, stays in context, and supports two clear modes: `提取 A` and `映射 B`.

## Why This Change

The current UX has two structural problems:

- Chrome action popups are fundamentally cramped and easy to outgrow
- The separate workspace page breaks context because actions end up targeting the workspace tab instead of the actual A or B page

The new design fixes both by making the current page the primary surface.

## Primary Interaction Model

### Entry

The user clicks the extension icon.

Instead of opening a big popup or switching to a separate workspace page, the extension toggles a right sidebar inside the current page.

### Sidebar Modes

The sidebar has two top-level tabs:

- `提取 A`
- `映射 B`

The user switches modes explicitly. The extension does not guess which mode they intend.

## A Mode: 提取 A

This mode is for collecting source fields from the current page.

### Sidebar sections

- current page summary
- start and stop extraction
- extracted fields list
- per-field rename
- per-field delete

### Page behavior

When extraction starts:

- the page enters extraction mode
- hover highlights the current field candidate
- a small extraction helper panel remains visible
- pressing `Esc` exits extraction mode

### Extraction rules

- prefer the actual control value for inputs, textareas, selects, and editable widgets
- resolve the clicked target to the most specific field candidate
- reject ambiguous containers that contain multiple controls
- use stable source keys so repeat extraction of the same field replaces the previous value instead of duplicating it

## B Mode: 映射 B

This mode is for scanning the current page, mapping source fields to target fields, and pasting values.

### Sidebar sections

- current page summary
- scan target fields button
- target fields list
- per-target delete
- template selector and save action
- mapping rows
- paste button
- result summary

### Scanning rules

- scan supported controls on the current page only
- prefer explicit labels
- for enterprise form rows, prefer the sibling row label before placeholder text
- never label a field as `请输入...` when a better row label exists

## State Model

### Global shared state in `chrome.storage.local`

- extracted source fields
- saved templates
- current mappings

### Current page local state

- sidebar open or closed
- active sidebar mode
- target fields scanned on this page
- latest paste result on this page
- extraction mode active or inactive
- highlighted field candidate

This keeps A and B pages connected through storage while keeping per-page scanning local.

## Sidebar UI Design

The sidebar should feel like a tool panel, not a modal.

### Layout

- fixed to the right side of the page
- desktop width around `420px` to `480px`
- full page height
- independent scrolling
- visible collapse button

### Visual behavior

- does not resize the page content permanently
- overlays above the page with strong z-index
- uses isolated class names under one root node
- can move to shadow DOM later if page CSS conflicts become a real issue

## Extension Entry Changes

The Chrome action icon should no longer open the large popup workflow.

Instead:

- remove `default_popup` from the action
- use `chrome.action.onClicked` in the background service worker
- on click, send a `toggle-sidebar` message to the current tab
- if the receiver is missing, inject the content runtime script and retry

## Migration Plan

### Keep

- extraction logic
- scanning logic
- mapping persistence
- paste result reporting

### Replace or deprecate

- popup as the primary working surface
- workspace page as the primary working surface

The popup and workspace files can remain temporarily for backward compatibility, but the main path should move to the sidebar.

## Error Handling

The sidebar should surface page-specific errors clearly.

- extraction ambiguity: ask the user to click a more specific field
- scan failure: explain that no supported target fields were found
- paste failure: show per-field reason
- injection failure: explain that the current page cannot host the sidebar

## Acceptance Criteria

- clicking the extension icon opens and closes the current page sidebar
- A page extraction can be done without leaving the page
- B page scanning and mapping can be done without leaving the page
- source fields persist across pages
- workspace page is no longer needed for the normal flow

## Workspace Note

This workspace is still not a git repository, so this design document cannot be committed yet.
