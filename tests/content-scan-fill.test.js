import { describe, expect, it, vi } from "vitest";
import { applyMappings, fillFieldValue, scanTargetFields } from "../content.js";

describe("scanTargetFields", () => {
  it("scans fillable controls into normalized target field records", () => {
    document.body.innerHTML = `
      <label for="city">City</label>
      <input id="city" name="city" type="text" />
    `;

    const fields = scanTargetFields();

    expect(fields).toHaveLength(1);
    expect(fields[0].label).toBe("City");
    expect(fields[0].controlType).toBe("text");
  });

  it("prefers the row label over placeholder for custom form layouts", () => {
    document.body.innerHTML = `
      <div class="form-row">
        <div class="form-label">合同类别</div>
        <div class="form-control">
          <input placeholder="请输入合同类别" value="学校" />
        </div>
      </div>
    `;

    const fields = scanTargetFields();

    expect(fields).toHaveLength(1);
    expect(fields[0].label).toBe("合同类别");
  });
});

describe("fillFieldValue", () => {
  it("fills text inputs and dispatches change events", () => {
    document.body.innerHTML = `<input name="city" type="text" />`;
    const input = document.querySelector("input");
    const changeSpy = vi.fn();

    input.addEventListener("change", changeSpy);

    const result = fillFieldValue(input, { controlType: "text" }, "Shanghai");

    expect(result.status).toBe("success");
    expect(input.value).toBe("Shanghai");
    expect(changeSpy).toHaveBeenCalled();
  });

  it("uses the native input setter when the element has its own value setter", () => {
    document.body.innerHTML = `<input name="city" type="text" />`;
    const input = document.querySelector("input");
    const prototypeDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    const ownSetterSpy = vi.fn();

    Object.defineProperty(input, "value", {
      configurable: true,
      get() {
        return prototypeDescriptor.get.call(this);
      },
      set(nextValue) {
        ownSetterSpy(nextValue);
      }
    });

    const result = fillFieldValue(input, { controlType: "text" }, "Shanghai");

    expect(result.status).toBe("success");
    expect(input.value).toBe("Shanghai");
    expect(ownSetterSpy).not.toHaveBeenCalled();
  });

  it("fills select controls by visible text", () => {
    document.body.innerHTML = `
      <select name="city">
        <option value="">Please choose</option>
        <option value="sh">Shanghai</option>
      </select>
    `;

    const select = document.querySelector("select");

    const result = fillFieldValue(select, { controlType: "select" }, "Shanghai");

    expect(result.status).toBe("success");
    expect(select.value).toBe("sh");
  });

  it("selects an option for searchable combobox widgets instead of only writing visible text", () => {
    document.body.innerHTML = `
      <div class="form-row">
        <div class="form-label">合同类别</div>
        <div class="form-control">
          <input
            id="contractTypeDisplay"
            type="text"
            role="combobox"
            aria-haspopup="listbox"
            aria-controls="contractTypeListbox"
            readonly
          />
          <input id="contractTypeValue" type="hidden" value="" />
        </div>
      </div>
      <div id="contractTypeListbox" role="listbox" hidden>
        <div role="option" data-value="school">学校</div>
        <div role="option" data-value="unit">单位</div>
      </div>
    `;

    const combobox = document.querySelector("#contractTypeDisplay");
    const hiddenInput = document.querySelector("#contractTypeValue");
    const listbox = document.querySelector("#contractTypeListbox");
    const changeSpy = vi.fn();

    combobox.addEventListener("click", () => {
      listbox.hidden = false;
      combobox.setAttribute("aria-expanded", "true");
    });

    for (const option of listbox.querySelectorAll('[role="option"]')) {
      option.addEventListener("click", () => {
        combobox.value = option.textContent.trim();
        hiddenInput.value = option.getAttribute("data-value");
        hiddenInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }

    hiddenInput.addEventListener("change", changeSpy);

    const result = fillFieldValue(combobox, { controlType: "searchable-select" }, "单位");

    expect(result.status).toBe("success");
    expect(combobox.value).toBe("单位");
    expect(hiddenInput.value).toBe("unit");
    expect(changeSpy).toHaveBeenCalled();
  });
});

describe("applyMappings", () => {
  it("prefers the visible selector match when multiple inputs share the same name", () => {
    document.body.innerHTML = `
      <div hidden>
        <label for="hiddenContractName">合同名称</label>
        <input id="hiddenContractName" name="contractName" type="text" />
      </div>
      <div class="dialog">
        <label for="visibleContractName">合同名称</label>
        <input id="visibleContractName" name="contractName" type="text" />
      </div>
    `;

    const [result] = applyMappings(
      [
        {
          sourceFieldId: "src-1",
          targetFieldId: "tgt-1",
          selector: 'input[name="contractName"]',
          targetField: {
            controlType: "text",
            hints: {
              label: "合同名称",
              name: "contractName"
            }
          }
        }
      ],
      [{ id: "src-1", value: "龙印合同管理系统" }]
    );

    expect(result.status).toBe("success");
    expect(document.querySelector("#hiddenContractName").value).toBe("");
    expect(document.querySelector("#visibleContractName").value).toBe("龙印合同管理系统");
  });
});
