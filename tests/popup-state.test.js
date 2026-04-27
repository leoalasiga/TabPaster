import { describe, expect, it } from "vitest";
import {
  createInitialPopupState,
  reducePopupState,
  resolveMappingsForRefresh
} from "../popup.js";

describe("createInitialPopupState", () => {
  it("starts with empty collections", () => {
    const state = createInitialPopupState();

    expect(state.sourceFields).toEqual([]);
    expect(state.targetFields).toEqual([]);
    expect(state.templates).toEqual([]);
  });
});

describe("reducePopupState", () => {
  it("stores extracted fields in popup state", () => {
    const state = createInitialPopupState();
    const next = reducePopupState(state, {
      type: "sourceFieldCaptured",
      payload: { id: "src_1", name: "Name", value: "Alice" }
    });

    expect(next.sourceFields).toHaveLength(1);
  });

  it("creates or updates a one-to-one mapping row", () => {
    const state = createInitialPopupState();
    const next = reducePopupState(state, {
      type: "mappingUpdated",
      payload: { sourceFieldId: "src_1", targetFieldId: "tgt_1" }
    });

    expect(next.mappings[0]).toEqual({ sourceFieldId: "src_1", targetFieldId: "tgt_1" });
  });

  it("renames a captured source field", () => {
    const state = reducePopupState(createInitialPopupState(), {
      type: "sourceFieldCaptured",
      payload: { id: "src_1", name: "Name", value: "Alice" }
    });

    const next = reducePopupState(state, {
      type: "sourceFieldRenamed",
      payload: { id: "src_1", name: "Candidate Name" }
    });

    expect(next.sourceFields[0].name).toBe("Candidate Name");
  });

  it("replaces an existing captured field when the source key matches", () => {
    const state = reducePopupState(createInitialPopupState(), {
      type: "sourceFieldCaptured",
      payload: { id: "src_1", sourceKey: "page::name", name: "客户姓名", value: "旧值" }
    });

    const next = reducePopupState(state, {
      type: "sourceFieldCaptured",
      payload: { id: "src_2", sourceKey: "page::name", name: "客户姓名", value: "新值" }
    });

    expect(next.sourceFields).toHaveLength(1);
    expect(next.sourceFields[0].value).toBe("新值");
    expect(next.sourceFields[0].id).toBe("src_2");
  });

  it("removes a source field and clears its mapping", () => {
    const state = {
      ...createInitialPopupState(),
      sourceFields: [{ id: "src_1", name: "合同类别", value: "学校" }],
      mappings: [{ sourceFieldId: "src_1", targetFieldId: "tgt_1" }]
    };

    const next = reducePopupState(state, {
      type: "sourceFieldRemoved",
      payload: { id: "src_1" }
    });

    expect(next.sourceFields).toEqual([]);
    expect(next.mappings).toEqual([]);
  });

  it("removes a target field and clears related mappings", () => {
    const state = {
      ...createInitialPopupState(),
      targetFields: [{ id: "tgt_1", label: "合同类别" }],
      mappings: [{ sourceFieldId: "src_1", targetFieldId: "tgt_1" }]
    };

    const next = reducePopupState(state, {
      type: "targetFieldRemoved",
      payload: { id: "tgt_1" }
    });

    expect(next.targetFields).toEqual([]);
    expect(next.mappings).toEqual([]);
  });

  it("replaces an existing captured target field when the target key matches", () => {
    const state = reducePopupState(createInitialPopupState(), {
      type: "targetFieldCaptured",
      payload: {
        id: "tgt_1",
        targetKey: 'target:input[name="contractType"]:合同类别',
        label: "合同类别",
        selector: 'input[name="contractType"]'
      }
    });

    const next = reducePopupState(state, {
      type: "targetFieldCaptured",
      payload: {
        id: "tgt_2",
        targetKey: 'target:input[name="contractType"]:合同类别',
        label: "合同类别",
        selector: 'input[name="contractType"]'
      }
    });

    expect(next.targetFields).toHaveLength(1);
    expect(next.targetFields[0].id).toBe("tgt_2");
  });

  it("tracks the active capture mode for clearer A/B extraction feedback", () => {
    const state = createInitialPopupState();
    const next = reducePopupState(state, {
      type: "captureModeChanged",
      payload: "target"
    });

    expect(next.captureMode).toBe("target");
  });

  it("keeps the current mappings when only the selected template changes", () => {
    const state = {
      ...createInitialPopupState(),
      mappings: [{ sourceFieldId: "src_1", targetFieldId: "tgt_2" }]
    };

    const next = reducePopupState(state, {
      type: "templateSelected",
      payload: {
        id: "tpl_1",
        name: "模板A",
        mappings: [{ sourceFieldId: "legacy_src", targetFieldId: "legacy_tgt" }]
      }
    });

    expect(next.selectedTemplateId).toBe("tpl_1");
    expect(next.templateName).toBe("模板A");
    expect(next.mappings).toEqual(state.mappings);
  });
});

describe("resolveMappingsForRefresh", () => {
  it("keeps stored current mappings instead of rehydrating template defaults", () => {
    const template = {
      mappingRules: [
        {
          sourceFieldName: "合同类别",
          targetFieldLabel: "合同类别",
          targetFieldSelector: "#contractType"
        },
        {
          sourceFieldName: "合同名称",
          targetFieldLabel: "合同名称",
          targetFieldSelector: "#contractName"
        }
      ]
    };

    const sourceFields = [
      { id: "src_1", name: "合同类别" },
      { id: "src_2", name: "合同名称" }
    ];
    const targetFields = [
      { id: "tgt_1", label: "合同类别", selector: "#contractType" },
      { id: "tgt_2", label: "合同名称", selector: "#contractName" },
      { id: "tgt_3", label: "提醒时间", selector: "#reminderTime" }
    ];
    const currentMappings = [{ sourceFieldId: "src_1", targetFieldId: "tgt_3" }];

    expect(resolveMappingsForRefresh(template, sourceFields, targetFields, currentMappings)).toEqual(
      currentMappings
    );
  });

  it("falls back to template hydration when there is no stored current mapping", () => {
    const template = {
      mappingRules: [
        {
          sourceFieldName: "合同类别",
          targetFieldLabel: "合同类别",
          targetFieldSelector: "#contractType"
        }
      ]
    };

    const sourceFields = [{ id: "src_1", name: "合同类别" }];
    const targetFields = [{ id: "tgt_1", label: "合同类别", selector: "#contractType" }];

    expect(resolveMappingsForRefresh(template, sourceFields, targetFields, [])).toEqual([
      { sourceFieldId: "src_1", targetFieldId: "tgt_1" }
    ]);
  });
});
