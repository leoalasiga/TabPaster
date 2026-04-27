import { describe, expect, it } from "vitest";
import {
  buildFieldSelector,
  extractFieldHints,
  getControlType,
  isSupportedControl
} from "../lib/selectors.js";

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

  it("builds a unique selector when the input has no name or id", () => {
    document.body.innerHTML = `
      <div class="dialog">
        <div class="row"><input type="text" placeholder="请输入合同名称" /></div>
        <div class="row"><input type="text" placeholder="请输入合同编号" /></div>
      </div>
    `;

    const input = document.querySelectorAll("input")[1];
    const selector = buildFieldSelector(input);

    expect(selector).not.toBe("input");
    expect(document.querySelector(selector)).toBe(input);
  });
});

describe("extractFieldHints", () => {
  it("reads label text for a supported control", () => {
    document.body.innerHTML = `
      <label for="fullName">Full Name</label>
      <input id="fullName" name="fullName" type="text" placeholder="Enter name" />
    `;

    const input = document.querySelector("input");

    expect(getControlType(input)).toBe("text");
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

  it("reads an ancestor row label before relying on placeholder text", () => {
    document.body.innerHTML = `
      <div class="form-row">
        <div class="form-label">合同类别</div>
        <div class="form-control">
          <input placeholder="请输入合同类别" value="学校" />
        </div>
      </div>
    `;

    const input = document.querySelector("input");

    expect(extractFieldHints(input).label).toBe("合同类别");
  });

  it("ignores validation text and keeps the real field label", () => {
    document.body.innerHTML = `
      <div class="form-row">
        <div class="form-label">合同编号</div>
        <div class="form-control">
          <input placeholder="请输入合同编号" value="" />
        </div>
        <div class="form-error">合同编号不能为空</div>
      </div>
    `;

    const input = document.querySelector("input");

    expect(extractFieldHints(input).label).toBe("合同编号");
  });

  it("treats combobox inputs as searchable selects", () => {
    document.body.innerHTML = `
      <div class="form-row">
        <div class="form-label">合同类别</div>
        <div class="form-control">
          <input
            type="text"
            role="combobox"
            aria-haspopup="listbox"
            aria-controls="contract-type-options"
            readonly
          />
        </div>
      </div>
    `;

    const input = document.querySelector("input");

    expect(isSupportedControl(input)).toBe(true);
    expect(getControlType(input)).toBe("searchable-select");
    expect(extractFieldHints(input).label).toBe("合同类别");
  });
});
