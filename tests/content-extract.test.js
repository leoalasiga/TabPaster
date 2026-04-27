import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginExtractionSession,
  beginTargetExtractionSession,
  buildSourceFieldKey,
  deriveVisibleText,
  endExtractionSession,
  extractSourceFieldsFromTemplate,
  guessFieldName,
  resolveExtractionTarget
} from "../content.js";

describe("deriveVisibleText", () => {
  it("captures visible text from a clicked element", () => {
    document.body.innerHTML = `<button> Alice Chen </button>`;
    const button = document.querySelector("button");

    expect(deriveVisibleText(button)).toBe("Alice Chen");
  });

  it("ignores aria-hidden text content", () => {
    document.body.innerHTML = `<div><span aria-hidden="true">Hidden</span></div>`;
    const div = document.querySelector("div");

    expect(deriveVisibleText(div)).toBe("");
  });

  it("reads input values when the clicked source field is a form control", () => {
    document.body.innerHTML = `<input value="赖肇珊" />`;
    const input = document.querySelector("input");

    expect(deriveVisibleText(input)).toBe("赖肇珊");
  });

  it("reads selected option text for select controls", () => {
    document.body.innerHTML = `
      <select>
        <option>中国大陆 +86</option>
        <option selected>中国香港 +852</option>
      </select>
    `;
    const select = document.querySelector("select");

    expect(deriveVisibleText(select)).toBe("中国香港 +852");
  });
});

describe("guessFieldName", () => {
  it("prefers nearby labels when available", () => {
    document.body.innerHTML = `
      <div>
        <span>Candidate Name</span>
        <button>Alice Chen</button>
      </div>
    `;

    const button = document.querySelector("button");

    expect(guessFieldName(button, "Alice Chen")).toBe("Candidate Name");
  });

  it("uses the associated form label for inputs", () => {
    document.body.innerHTML = `
      <label for="receiver">收货人姓名</label>
      <input id="receiver" value="赖肇珊" />
    `;

    const input = document.querySelector("input");

    expect(guessFieldName(input, "赖肇珊")).toBe("收货人姓名");
  });

  it("prefers a row label over placeholder text for custom select-like controls", () => {
    document.body.innerHTML = `
      <div class="form-row">
        <div class="form-label">合同类别</div>
        <div class="form-control">
          <input placeholder="请输入合同类别" value="学校" />
        </div>
      </div>
    `;

    const input = document.querySelector("input");

    expect(guessFieldName(input, "学校")).toBe("合同类别");
  });
});

describe("resolveExtractionTarget", () => {
  it("prefers the single form control inside a field row", () => {
    document.body.innerHTML = `
      <div class="field-row">
        <label>合同类别</label>
        <div class="field-shell">
          <input value="学校" />
        </div>
      </div>
    `;

    const shell = document.querySelector(".field-shell");
    const input = document.querySelector("input");

    expect(resolveExtractionTarget(shell)).toBe(input);
  });

  it("refuses ambiguous containers that contain multiple controls", () => {
    document.body.innerHTML = `
      <div class="dialog">
        <div class="row"><label>合同名称</label><input value="1" /></div>
        <div class="row"><label>合同编号</label><input value="2" /></div>
      </div>
    `;

    const dialog = document.querySelector(".dialog");

    expect(resolveExtractionTarget(dialog)).toBeNull();
  });
});

describe("buildSourceFieldKey", () => {
  it("builds a stable key for labeled controls", () => {
    document.body.innerHTML = `
      <label for="customerName">客户姓名</label>
      <input id="customerName" name="customerName" value="大成小学" />
    `;

    const input = document.querySelector("input");

    expect(buildSourceFieldKey(input)).toContain("customerName");
  });
});

describe("extractSourceFieldsFromTemplate", () => {
  it("re-extracts current page values from saved template rules", () => {
    document.body.innerHTML = `
      <label for="contractName">合同名称</label>
      <input id="contractName" name="contractName" value="老合同" />
    `;

    const input = document.querySelector("input");
    const sourceKey = buildSourceFieldKey(input);
    input.value = "新合同";

    const fields = extractSourceFieldsFromTemplate([
      {
        sourceFieldName: "合同名称",
        sourceFieldKey: sourceKey
      }
    ]);

    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({
      name: "合同名称",
      value: "新合同",
      sourceKey
    });
  });

  it("prefers the originally captured control when multiple fields share the same name", () => {
    document.body.innerHTML = `
      <section class="table-filters">
        <label>合同名称<input name="contractName" value="列表筛选值" /></label>
      </section>
      <div id="edit-modal">
        <label>合同名称<input name="contractName" value="弹窗里的正确值" /></label>
      </div>
    `;

    const modalInput = document.querySelector("#edit-modal input");
    const sourceKey = buildSourceFieldKey(modalInput);

    const fields = extractSourceFieldsFromTemplate([
      {
        sourceFieldName: "合同名称",
        sourceFieldKey: sourceKey
      }
    ]);

    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({
      name: "合同名称",
      value: "弹窗里的正确值",
      sourceKey
    });
  });

  it("recovers older templates with ambiguous name-based source keys by preferring the later matching field", () => {
    document.body.innerHTML = `
      <section class="table-filters">
        <label>合同名称<input name="contractName" value="列表筛选值" /></label>
      </section>
      <div class="modal-shell">
        <label>合同名称<input name="contractName" value="弹窗里的正确值" /></label>
      </div>
    `;

    const fields = extractSourceFieldsFromTemplate([
      {
        sourceFieldName: "合同名称",
        sourceFieldKey: "source:name:contractName:合同名称"
      }
    ]);

    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({
      name: "合同名称",
      value: "弹窗里的正确值"
    });
  });
});

describe("beginExtractionSession", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("captures the clicked field through the provided callback", () => {
    document.body.innerHTML = `<button> Alice Chen </button>`;
    const onFieldCaptured = vi.fn();

    beginExtractionSession({ onFieldCaptured });
    document.querySelector("button").click();
    endExtractionSession();

    expect(onFieldCaptured).toHaveBeenCalledTimes(1);
    expect(onFieldCaptured.mock.calls[0][0].value).toBe("Alice Chen");
    expect(onFieldCaptured.mock.calls[0][0].sourceKey).toBeTruthy();
  });

  it("stops capturing after escape is pressed", () => {
    document.body.innerHTML = `<button> Alice Chen </button>`;
    const onFieldCaptured = vi.fn();

    beginExtractionSession({ onFieldCaptured });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.querySelector("button").click();

    expect(onFieldCaptured).not.toHaveBeenCalled();
  });

  it("captures target fields with selector metadata for page B mapping", () => {
    document.body.innerHTML = `
      <label for="contractType">合同类别</label>
      <input id="contractType" name="contractType" value="学校" />
    `;
    const onFieldCaptured = vi.fn();

    beginTargetExtractionSession({ onFieldCaptured });
    document.querySelector("input").click();
    endExtractionSession();

    expect(onFieldCaptured).toHaveBeenCalledTimes(1);
    expect(onFieldCaptured.mock.calls[0][0]).toMatchObject({
      label: "合同类别",
      controlType: "text",
      selector: "#contractType"
    });
    expect(onFieldCaptured.mock.calls[0][0].targetKey).toBeTruthy();
  });

  it("switches from source capture to target capture on the same page", () => {
    document.body.innerHTML = `
      <label for="contractType">合同类别</label>
      <input id="contractType" name="contractType" value="学校" />
    `;
    const onSourceCaptured = vi.fn();
    const onTargetCaptured = vi.fn();

    beginExtractionSession({ onFieldCaptured: onSourceCaptured });
    beginTargetExtractionSession({ onFieldCaptured: onTargetCaptured });
    document.querySelector("input").click();
    endExtractionSession();

    expect(onSourceCaptured).not.toHaveBeenCalled();
    expect(onTargetCaptured).toHaveBeenCalledTimes(1);
    expect(onTargetCaptured.mock.calls[0][0].targetKey).toBeTruthy();
  });
});
