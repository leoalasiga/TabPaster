import { afterEach, describe, expect, it, vi } from "vitest";

function createStorageGetMock(values) {
  return vi.fn(async (key) => ({
    [key]: values[key]
  }));
}

function createPopupDom() {
  document.body.innerHTML = `
    <main id="app" class="popup">
      <p id="status-text"></p>
      <p id="capture-mode-text"></p>
      <ul id="source-fields"></ul>
      <ul id="target-fields"></ul>
      <ul id="mapping-list"></ul>
      <input id="template-name" type="text" />
      <select id="template-select"></select>
      <ul id="results-list"></ul>
      <div id="workspace-page-context"></div>
      <p id="workspace-subtitle"></p>
      <div id="workspace-mode-badge"></div>
      <button id="start-extract" type="button"></button>
      <button id="extract-template-source" type="button"></button>
      <button id="scan-targets" type="button"></button>
      <button id="clear-source" type="button"></button>
      <button id="save-template" type="button"></button>
      <button id="paste-fields" type="button"></button>
    </main>
  `;
}

describe("popup rendering", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete globalThis.chrome;
    document.body.innerHTML = "";
  });

  it("shows extracted source values in the mapping list", async () => {
    createPopupDom();
    vi.resetModules();

    globalThis.chrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, url: "https://example.com/form", title: "合同页" }]),
        sendMessage: vi.fn()
      },
      scripting: {
        executeScript: vi.fn()
      },
      storage: {
        local: {
          get: createStorageGetMock({
            pageFieldMapperTemplates: [],
            pageFieldMapperCurrentSourceFields: [
              { id: "src_1", name: "合同类别", value: "学校" }
            ],
            pageFieldMapperCurrentTargetFields: [
              { id: "tgt_1", label: "合同类别", selector: "#contractType", controlType: "text" }
            ],
            pageFieldMapperCurrentMappings: [
              { sourceFieldId: "src_1", targetFieldId: "tgt_1" }
            ],
            pageFieldMapperCurrentTemplateId: ""
          }),
          set: vi.fn()
        },
        onChanged: {
          addListener: vi.fn()
        }
      },
      runtime: {
        getURL: vi.fn((path) => path)
      }
    };

    await import("../popup.js");
    await Promise.resolve();
    await Promise.resolve();

    expect(document.querySelector("#mapping-list")?.textContent).toContain("已提取：学校");
  });
});
