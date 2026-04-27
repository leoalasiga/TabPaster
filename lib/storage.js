export const STORAGE_KEYS = {
  templates: "pageFieldMapperTemplates",
  currentTemplateId: "pageFieldMapperCurrentTemplateId",
  currentSourceFields: "pageFieldMapperCurrentSourceFields",
  currentTargetFields: "pageFieldMapperCurrentTargetFields",
  currentMappings: "pageFieldMapperCurrentMappings",
  sidebarPreferences: "pageFieldMapperSidebarPrefs"
};

function getStorageArea() {
  return globalThis.chrome?.storage?.local;
}

export async function loadTemplates() {
  const storage = getStorageArea();

  if (!storage?.get) {
    return [];
  }

  const result = await storage.get(STORAGE_KEYS.templates);

  return result?.[STORAGE_KEYS.templates] ?? [];
}

export async function saveTemplates(templates) {
  const storage = getStorageArea();

  if (!storage?.set) {
    throw new Error("chrome.storage.local.set is not available");
  }

  await storage.set({ [STORAGE_KEYS.templates]: templates });
}

export async function loadCurrentSourceFields() {
  const storage = getStorageArea();

  if (!storage?.get) {
    return [];
  }

  const result = await storage.get(STORAGE_KEYS.currentSourceFields);

  return result?.[STORAGE_KEYS.currentSourceFields] ?? [];
}

export async function loadCurrentTemplateId() {
  const storage = getStorageArea();

  if (!storage?.get) {
    return "";
  }

  const result = await storage.get(STORAGE_KEYS.currentTemplateId);

  return result?.[STORAGE_KEYS.currentTemplateId] ?? "";
}

export async function saveCurrentTemplateId(templateId) {
  const storage = getStorageArea();

  if (!storage?.set) {
    throw new Error("chrome.storage.local.set is not available");
  }

  await storage.set({ [STORAGE_KEYS.currentTemplateId]: templateId });
}

export async function saveCurrentSourceFields(fields) {
  const storage = getStorageArea();

  if (!storage?.set) {
    throw new Error("chrome.storage.local.set is not available");
  }

  await storage.set({ [STORAGE_KEYS.currentSourceFields]: fields });
}

export async function loadCurrentTargetFields() {
  const storage = getStorageArea();

  if (!storage?.get) {
    return [];
  }

  const result = await storage.get(STORAGE_KEYS.currentTargetFields);

  return result?.[STORAGE_KEYS.currentTargetFields] ?? [];
}

export async function saveCurrentTargetFields(fields) {
  const storage = getStorageArea();

  if (!storage?.set) {
    throw new Error("chrome.storage.local.set is not available");
  }

  await storage.set({ [STORAGE_KEYS.currentTargetFields]: fields });
}

export async function loadCurrentMappings() {
  const storage = getStorageArea();

  if (!storage?.get) {
    return [];
  }

  const result = await storage.get(STORAGE_KEYS.currentMappings);

  return result?.[STORAGE_KEYS.currentMappings] ?? [];
}

export async function saveCurrentMappings(mappings) {
  const storage = getStorageArea();

  if (!storage?.set) {
    throw new Error("chrome.storage.local.set is not available");
  }

  await storage.set({ [STORAGE_KEYS.currentMappings]: mappings });
}

export async function loadSidebarPreferences() {
  const storage = getStorageArea();

  if (!storage?.get) {
    return {};
  }

  const result = await storage.get(STORAGE_KEYS.sidebarPreferences);

  return result?.[STORAGE_KEYS.sidebarPreferences] ?? {};
}

export async function saveSidebarPreferences(preferences) {
  const storage = getStorageArea();

  if (!storage?.set) {
    throw new Error("chrome.storage.local.set is not available");
  }

  await storage.set({ [STORAGE_KEYS.sidebarPreferences]: preferences });
}
