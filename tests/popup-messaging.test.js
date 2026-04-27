import { describe, expect, it, vi } from "vitest";
import {
  canInjectContentScript,
  sendMessageToTabWithBootstrap
} from "../popup.js";

describe("canInjectContentScript", () => {
  it("allows regular https pages", () => {
    expect(canInjectContentScript({ url: "https://member1.taobao.com/path" })).toBe(true);
  });

  it("blocks browser internal pages", () => {
    expect(canInjectContentScript({ url: "chrome://extensions" })).toBe(false);
  });
});

describe("sendMessageToTabWithBootstrap", () => {
  it("retries after injecting the content script when the receiver is missing", async () => {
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

    const response = await sendMessageToTabWithBootstrap(
      { id: 123, url: "https://member1.taobao.com/path" },
      { type: "page-field-mapper/start-extraction" },
      chromeApi
    );

    expect(chromeApi.scripting.executeScript).toHaveBeenCalledWith({
      target: { tabId: 123 },
      files: ["content.runtime.js"]
    });
    expect(chromeApi.tabs.sendMessage).toHaveBeenCalledTimes(2);
    expect(response).toEqual({ ok: true });
  });

  it("throws a friendly error when the page cannot host the content script", async () => {
    const chromeApi = {
      tabs: {
        sendMessage: vi
          .fn()
          .mockRejectedValueOnce(new Error("Could not establish connection. Receiving end does not exist."))
      },
      scripting: {
        executeScript: vi.fn()
      }
    };

    await expect(
      sendMessageToTabWithBootstrap(
        { id: 123, url: "chrome://extensions" },
        { type: "page-field-mapper/start-extraction" },
        chromeApi
      )
    ).rejects.toThrow("当前页面不允许注入插件脚本");
  });
});
