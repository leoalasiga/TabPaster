import { describe, expect, it, vi } from "vitest";
import {
  loadCurrentMappings,
  loadCurrentSourceFields,
  loadCurrentTemplateId,
  loadCurrentTargetFields,
  loadSidebarPreferences,
  loadTemplates,
  saveCurrentMappings,
  saveCurrentSourceFields,
  saveCurrentTemplateId,
  saveCurrentTargetFields,
  saveSidebarPreferences,
  saveTemplates
} from "../lib/storage.js";

describe("saveTemplates", () => {
  it("writes templates under a stable key", async () => {
    const set = vi.fn().mockResolvedValue();
    global.chrome = {
      storage: {
        local: { set }
      }
    };

    await saveTemplates([{ id: "tpl_1" }]);

    expect(set).toHaveBeenCalledWith({ pageFieldMapperTemplates: [{ id: "tpl_1" }] });
  });
});

describe("loadTemplates", () => {
  it("returns an empty list when storage is empty", async () => {
    global.chrome = {
      storage: {
        local: { get: vi.fn().mockResolvedValue({}) }
      }
    };

    await expect(loadTemplates()).resolves.toEqual([]);
  });
});

describe("source field session storage", () => {
  it("saves and loads extracted source fields", async () => {
    const memory = {};

    global.chrome = {
      storage: {
        local: {
          set: async (value) => Object.assign(memory, value),
          get: async (key) => ({ [key]: memory[key] })
        }
      }
    };

    const fields = [{ id: "src_1", name: "Name", value: "Alice" }];

    await saveCurrentSourceFields(fields);
    await expect(loadCurrentSourceFields()).resolves.toEqual(fields);
  });
});

describe("mapping session storage", () => {
  it("saves and loads current mappings", async () => {
    const memory = {};

    global.chrome = {
      storage: {
        local: {
          set: async (value) => Object.assign(memory, value),
          get: async (key) => ({ [key]: memory[key] })
        }
      }
    };

    const mappings = [{ sourceFieldId: "src_1", targetFieldId: "tgt_1" }];

    await saveCurrentMappings(mappings);
    await expect(loadCurrentMappings()).resolves.toEqual(mappings);
  });
});

describe("template session storage", () => {
  it("saves and loads the current template id", async () => {
    const memory = {};

    global.chrome = {
      storage: {
        local: {
          set: async (value) => Object.assign(memory, value),
          get: async (key) => ({ [key]: memory[key] })
        }
      }
    };

    await saveCurrentTemplateId("tpl_contract");
    await expect(loadCurrentTemplateId()).resolves.toBe("tpl_contract");
  });
});

describe("target field session storage", () => {
  it("saves and loads captured target fields", async () => {
    const memory = {};

    global.chrome = {
      storage: {
        local: {
          set: async (value) => Object.assign(memory, value),
          get: async (key) => ({ [key]: memory[key] })
        }
      }
    };

    const fields = [{ id: "tgt_1", label: "合同类别", selector: 'input[name="contractType"]' }];

    await saveCurrentTargetFields(fields);
    await expect(loadCurrentTargetFields()).resolves.toEqual(fields);
  });
});

describe("sidebar preference storage", () => {
  it("saves and loads sidebar preferences", async () => {
    const memory = {};

    global.chrome = {
      storage: {
        local: {
          set: async (value) => Object.assign(memory, value),
          get: async (key) => ({ [key]: memory[key] })
        }
      }
    };

    const preferences = { width: 520, mode: "map" };

    await saveSidebarPreferences(preferences);
    await expect(loadSidebarPreferences()).resolves.toEqual(preferences);
  });
});
