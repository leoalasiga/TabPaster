export function normalizeTemplateName(name) {
  return String(name ?? "").trim();
}

export function getTemplateSourceRules(template) {
  if (Array.isArray(template?.sourceRules) && template.sourceRules.length) {
    return template.sourceRules.filter((rule) => rule?.sourceFieldName || rule?.sourceFieldKey);
  }

  const sourceFields = Array.isArray(template?.sourceFields) ? template.sourceFields : [];

  return sourceFields
    .map((field) => ({
      sourceFieldName: field?.name ?? "",
      sourceFieldKey: field?.sourceKey ?? ""
    }))
    .filter((rule) => rule.sourceFieldName || rule.sourceFieldKey);
}

export function validateMappingTemplate(template) {
  const normalizedName = normalizeTemplateName(template?.name);
  const sourceFields = Array.isArray(template?.sourceFields) ? template.sourceFields : [];
  const mappings = Array.isArray(template?.mappings) ? template.mappings : [];

  if (!normalizedName) {
    return {
      valid: false,
      errors: ["请输入模板名称。"]
    };
  }

  if (!sourceFields.every((field) => field && typeof field.id === "string")) {
    return {
      valid: false,
      errors: ["模板中的 A 页字段缺少有效标识。"]
    };
  }

  if (!mappings.every((mapping) => mapping?.sourceFieldId && mapping?.targetFieldId)) {
    return {
      valid: false,
      errors: ["请先完成 A 页和 B 页字段映射。"]
    };
  }

  return {
    valid: true,
    errors: []
  };
}

export function createTemplateRecord(template) {
  const sourceFields = Array.isArray(template?.sourceFields) ? template.sourceFields : [];
  const mappings = Array.isArray(template?.mappings) ? template.mappings : [];
  const targetFields = Array.isArray(template?.targetFields) ? template.targetFields : [];
  const sourceFieldIndex = new Map(sourceFields.map((field) => [field.id, field]));
  const targetFieldIndex = new Map(targetFields.map((field) => [field.id, field]));

  return {
    id: `tpl_${crypto.randomUUID()}`,
    name: normalizeTemplateName(template?.name),
    sourceFields,
    sourceRules: getTemplateSourceRules({ sourceFields }),
    mappings,
    targetFields,
    mappingRules: mappings
      .map((mapping) => {
        const sourceField = sourceFieldIndex.get(mapping.sourceFieldId);
        const targetField = targetFieldIndex.get(mapping.targetFieldId);

        if (!sourceField || !targetField) {
          return null;
        }

        return {
          sourceFieldName: sourceField.name,
          targetFieldLabel: targetField.label,
          targetFieldSelector: targetField.selector,
          targetFieldHints: targetField.hints ?? {},
          controlType: targetField.controlType
        };
      })
      .filter(Boolean),
    targetPageSignature: template?.targetPageSignature ?? null,
    updatedAt: new Date().toISOString()
  };
}

export function summarizePasteResults(results) {
  const normalizedResults = Array.isArray(results) ? results : [];
  const successCount = normalizedResults.filter((result) => result.status === "success").length;

  return {
    successCount,
    failureCount: normalizedResults.length - successCount,
    results: normalizedResults
  };
}

export function hydrateMappingsFromTemplate(template, sourceFields, targetFields) {
  const rules = Array.isArray(template?.mappingRules) ? template.mappingRules : [];

  return rules
    .map((rule) => {
      const sourceField = sourceFields.find((field) => field.name === rule.sourceFieldName);
      const targetField =
        targetFields.find((field) => field.label === rule.targetFieldLabel) ??
        targetFields.find((field) => field.selector === rule.targetFieldSelector);

      if (!sourceField || !targetField) {
        return null;
      }

      return {
        sourceFieldId: sourceField.id,
        targetFieldId: targetField.id
      };
    })
    .filter(Boolean);
}
