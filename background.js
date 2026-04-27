import {
  loadCurrentSourceFields,
  loadCurrentTargetFields,
  saveCurrentTargetFields,
  saveCurrentSourceFields
} from "./lib/storage.js";

function canInjectContentScript(tab) {
  try {
    const url = new URL(tab?.url ?? "");
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function isMissingReceiverError(error) {
  return /Receiving end does not exist/i.test(String(error?.message ?? error));
}

async function sendMessageToTabWithBootstrap(tab, message, chromeApi = globalThis.chrome) {
  if (!tab?.id) {
    throw new Error("No active tab available");
  }

  try {
    return await chromeApi.tabs.sendMessage(tab.id, message);
  } catch (error) {
    if (!isMissingReceiverError(error)) {
      throw error;
    }

    if (!canInjectContentScript(tab)) {
      throw new Error("当前页面不允许注入插件脚本，请切换到普通网页后重试。");
    }

    await chromeApi.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.runtime.js"]
    });

    return chromeApi.tabs.sendMessage(tab.id, message);
  }
}

function upsertField(fields, nextField, stableKey) {
  const index = fields.findIndex((field) => {
    if (stableKey && field?.[stableKey] && nextField?.[stableKey]) {
      return field[stableKey] === nextField[stableKey];
    }

    return field.id === nextField.id;
  });

  if (index < 0) {
    return fields.concat(nextField);
  }

  const nextFields = [...fields];
  nextFields.splice(index, 1, nextField);
  return nextFields;
}

async function appendSourceField(field) {
  const fields = await loadCurrentSourceFields();
  await saveCurrentSourceFields(upsertField(fields, field, "sourceKey"));
}

async function appendTargetField(field) {
  const fields = await loadCurrentTargetFields();
  await saveCurrentTargetFields(upsertField(fields, field, "targetKey"));
}

export async function handleActionClick(tab, chromeApi = globalThis.chrome) {
  return sendMessageToTabWithBootstrap(tab, {
    type: "page-field-mapper/toggle-sidebar"
  }, chromeApi);
}

if (globalThis.chrome?.runtime?.onMessage) {
  globalThis.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "page-field-mapper/source-field-captured") {
      appendSourceField(message.payload)
        .then(() => sendResponse?.({ ok: true }))
        .catch((error) => sendResponse?.({ ok: false, error: error.message }));
      return true;
    }

    if (message?.type === "page-field-mapper/target-field-captured") {
      appendTargetField(message.payload)
        .then(() => sendResponse?.({ ok: true }))
        .catch((error) => sendResponse?.({ ok: false, error: error.message }));
      return true;
    }

    return false;
  });
}

if (globalThis.chrome?.action?.onClicked) {
  globalThis.chrome.action.onClicked.addListener((tab) => {
    handleActionClick(tab).catch(() => {});
  });
}
