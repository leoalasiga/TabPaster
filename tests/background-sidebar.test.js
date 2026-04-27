import { describe, expect, it, vi } from "vitest";
import { handleActionClick } from "../background.js";

describe("handleActionClick", () => {
  it("sends a sidebar toggle message to the clicked tab", async () => {
    const chromeApi = {
      tabs: {
        sendMessage: vi.fn().mockResolvedValue({ ok: true })
      },
      scripting: {
        executeScript: vi.fn()
      }
    };

    await handleActionClick({ id: 123, url: "https://example.com/app" }, chromeApi);

    expect(chromeApi.tabs.sendMessage).toHaveBeenCalledWith(123, {
      type: "page-field-mapper/toggle-sidebar"
    });
  });

  it("injects the runtime and retries when the receiver is missing", async () => {
    const chromeApi = {
      tabs: {
        sendMessage: vi
          .fn()
          .mockRejectedValueOnce(new Error("Could not establish connection. Receiving end does not exist."))
          .mockResolvedValueOnce({ ok: true })
      },
      scripting: {
        executeScript: vi.fn().mockResolvedValue()
      }
    };

    await handleActionClick({ id: 123, url: "https://example.com/app" }, chromeApi);

    expect(chromeApi.scripting.executeScript).toHaveBeenCalledWith({
      target: { tabId: 123 },
      files: ["content.runtime.js"]
    });
    expect(chromeApi.tabs.sendMessage).toHaveBeenCalledTimes(2);
  });
});
