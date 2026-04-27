import { describe, expect, it } from "vitest";
import {
  createTemplateRecord,
  getTemplateSourceRules,
  hydrateMappingsFromTemplate,
  normalizeTemplateName,
  validateMappingTemplate
} from "../lib/mappers.js";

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

  it("accepts a well-formed mapping template", () => {
    const result = validateMappingTemplate({
      name: "Template A",
      sourceFields: [{ id: "src_1", name: "Name", value: "Alice" }],
      mappings: [{ sourceFieldId: "src_1", targetFieldId: "tgt_1" }]
    });

    expect(result.valid).toBe(true);
  });
});

describe("createTemplateRecord", () => {
  it("creates a normalized template record", () => {
    const template = createTemplateRecord({
      name: "  Recruit Site A -> HR Form B  ",
      sourceFields: [{ id: "src_1", name: "Name", value: "Alice", sourceKey: "source:name:fullName:姓名" }],
      mappings: [{ sourceFieldId: "src_1", targetFieldId: "tgt_1" }],
      targetFields: [{ id: "tgt_1", label: "Applicant Name", selector: "input[name=name]" }]
    });

    expect(template.name).toBe("Recruit Site A -> HR Form B");
    expect(template.id).toMatch(/^tpl_/);
    expect(template.mappingRules[0].sourceFieldName).toBe("Name");
    expect(template.sourceRules[0]).toEqual({
      sourceFieldName: "Name",
      sourceFieldKey: "source:name:fullName:姓名"
    });
  });
});

describe("getTemplateSourceRules", () => {
  it("returns stored source rules when the template already has them", () => {
    const template = {
      sourceRules: [{ sourceFieldName: "合同名称", sourceFieldKey: "source:name:contractName:合同名称" }]
    };

    expect(getTemplateSourceRules(template)).toEqual(template.sourceRules);
  });

  it("falls back to legacy source fields for older templates", () => {
    const rules = getTemplateSourceRules({
      sourceFields: [{ id: "src_1", name: "合同编号", sourceKey: "source:name:contractCode:合同编号" }]
    });

    expect(rules).toEqual([{ sourceFieldName: "合同编号", sourceFieldKey: "source:name:contractCode:合同编号" }]);
  });
});

describe("hydrateMappingsFromTemplate", () => {
  it("rebuilds mappings by source field name for a new extraction session", () => {
    const template = createTemplateRecord({
      name: "Recruit Site A -> HR Form B",
      sourceFields: [{ id: "src_old", name: "Name", value: "Alice" }],
      mappings: [{ sourceFieldId: "src_old", targetFieldId: "tgt_1" }],
      targetFields: [{ id: "tgt_1", label: "Applicant Name", selector: "input[name=name]" }]
    });

    const mappings = hydrateMappingsFromTemplate(
      template,
      [{ id: "src_new", name: "Name", value: "Bob" }],
      [{ id: "tgt_live", label: "Applicant Name", selector: "input[name=name]" }]
    );

    expect(mappings).toEqual([{ sourceFieldId: "src_new", targetFieldId: "tgt_live" }]);
  });
});
