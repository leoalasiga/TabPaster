import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetStorageSyncForTests, setupStorageSync } from "../popup.js";
import { STORAGE_KEYS } from "../lib/storage.js";

describe("setupStorageSync", () => {
  beforeEach(() => {
    resetStorageSyncForTests();
  });

  it("refreshes popup state when source fields change in local storage", () => {
    const addListener = vi.fn();
    const refreshStoredState = vi.fn();
    const chromeApi = {
      storage: {
        onChanged: {
          addListener
        }
      }
    };

    setupStorageSync(refreshStoredState, chromeApi);

    const onChanged = addListener.mock.calls[0][0];
    onChanged(
      {
        [STORAGE_KEYS.currentSourceFields]: {
          oldValue: [],
          newValue: [{ id: "src_1", name: "客户姓名", value: "张三" }]
        }
      },
      "local"
    );

    expect(refreshStoredState).toHaveBeenCalledTimes(1);
  });

  it("ignores unrelated storage changes", () => {
    const addListener = vi.fn();
    const refreshStoredState = vi.fn();
    const chromeApi = {
      storage: {
        onChanged: {
          addListener
        }
      }
    };

    setupStorageSync(refreshStoredState, chromeApi);

    const onChanged = addListener.mock.calls[0][0];
    onChanged({ unrelated: { oldValue: 1, newValue: 2 } }, "sync");

    expect(refreshStoredState).not.toHaveBeenCalled();
  });
});
