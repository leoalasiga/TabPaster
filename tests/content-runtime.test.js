import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installContentScript } from "../content.js";

describe("installContentScript", () => {
  beforeEach(() => {
    globalThis.chrome = {
      runtime: {
        onMessage: {
          addListener: vi.fn()
        }
      }
    };
  });

  it("registers the content listener only once", () => {
    installContentScript();
    installContentScript();

    expect(globalThis.chrome.runtime.onMessage.addListener).toHaveBeenCalledTimes(1);
  });
});

describe("content.runtime.js", () => {
  it("bootstraps without relying on dynamic module import", () => {
    const testDir = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(resolve(testDir, "../content.runtime.js"), "utf8");

    expect(source.includes("import(")).toBe(false);
    expect(source.includes("chrome.runtime.onMessage.addListener")).toBe(true);
    expect(source.includes("data-pfm-captured-list")).toBe(true);
  });

  it("contains a sidebar root and mode tabs", () => {
    const testDir = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(resolve(testDir, "../content.runtime.js"), "utf8");

    expect(source.includes("data-pfm-sidebar")).toBe(true);
    expect(source.includes("提取 A")).toBe(true);
    expect(source.includes("映射 B")).toBe(true);
    expect(source.includes("page-field-mapper/toggle-sidebar")).toBe(true);
    expect(source.includes("data-pfm-sidebar-page")).toBe(true);
    expect(source.includes("page-field-mapper/sidebar-context")).toBe(true);
    expect(source.includes("data-pfm-sidebar-resize")).toBe(true);
    expect(source.includes("pageFieldMapperSidebarPrefs")).toBe(true);
  });

  it("starts target extraction capture when page B capture is requested", () => {
    const testDir = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(resolve(testDir, "../content.runtime.js"), "utf8");
    let onMessageListener = null;

    delete globalThis.__pageFieldMapperRuntimeBootstrapped;
    document.body.innerHTML = `
      <label for="contractType">合同类别</label>
      <input id="contractType" name="contractType" value="学校" />
    `;
    globalThis.chrome = {
      runtime: {
        onMessage: {
          addListener: vi.fn((listener) => {
            onMessageListener = listener;
          })
        },
        sendMessage: vi.fn()
      }
    };

    globalThis.eval(source);

    const sendResponse = vi.fn();
    onMessageListener?.({ type: "page-field-mapper/start-target-extraction" }, null, sendResponse);

    const overlay = document.querySelector('[data-pfm-role="page-field-mapper-extraction-overlay"]');
    expect(sendResponse).toHaveBeenCalledWith({ ok: true });
    expect(overlay).toBeTruthy();

    document.querySelector("input")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(globalThis.chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "page-field-mapper/target-field-captured",
        payload: expect.objectContaining({
          label: "合同类别",
          selector: "#contractType"
        })
      })
    );
  });
});
