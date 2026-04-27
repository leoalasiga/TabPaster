import {
  createTemplateRecord,
  getTemplateSourceRules,
  hydrateMappingsFromTemplate,
  summarizePasteResults,
  validateMappingTemplate
} from "./lib/mappers.js";
import {
  STORAGE_KEYS,
  loadCurrentMappings,
  loadCurrentSourceFields,
  loadCurrentTemplateId,
  loadCurrentTargetFields,
  loadTemplates,
  saveCurrentMappings,
  saveCurrentSourceFields,
  saveCurrentTemplateId,
  saveCurrentTargetFields,
  saveTemplates
} from "./lib/storage.js";

export function createInitialPopupState() {
  return {
    status: "准备就绪",
    captureMode: "idle",
    sourceFields: [],
    targetFields: [],
    templates: [],
    mappings: [],
    templateName: "",
    selectedTemplateId: "",
    pasteSummary: null,
    pasteResults: []
  };
}

export function reducePopupState(state, action) {
  switch (action.type) {
    case "statusChanged":
      return { ...state, status: action.payload };
    case "captureModeChanged":
      return { ...state, captureMode: action.payload };
    case "templatesLoaded":
      return { ...state, templates: action.payload };
    case "sourceFieldsLoaded":
      return { ...state, sourceFields: action.payload };
    case "targetFieldsScanned":
      return { ...state, targetFields: action.payload };
    case "targetFieldCaptured": {
      const existing = state.targetFields.findIndex((field) => {
        if (action.payload.targetKey && field.targetKey) {
          return field.targetKey === action.payload.targetKey;
        }

        return field.id === action.payload.id;
      });
      const targetFields = [...state.targetFields];

      if (existing >= 0) {
        targetFields.splice(existing, 1, action.payload);
      } else {
        targetFields.push(action.payload);
      }

      return { ...state, targetFields };
    }
    case "sourceFieldCaptured": {
      const existing = state.sourceFields.findIndex((field) => {
        if (action.payload.sourceKey && field.sourceKey) {
          return field.sourceKey === action.payload.sourceKey;
        }

        return field.id === action.payload.id;
      });
      const sourceFields = [...state.sourceFields];

      if (existing >= 0) {
        sourceFields.splice(existing, 1, action.payload);
      } else {
        sourceFields.push(action.payload);
      }

      return { ...state, sourceFields };
    }
    case "sourceFieldRenamed":
      return {
        ...state,
        sourceFields: state.sourceFields.map((field) =>
          field.id === action.payload.id ? { ...field, name: action.payload.name } : field
        )
      };
    case "sourceFieldRemoved":
      return {
        ...state,
        sourceFields: state.sourceFields.filter((field) => field.id !== action.payload.id),
        mappings: state.mappings.filter((mapping) => mapping.sourceFieldId !== action.payload.id)
      };
    case "targetFieldRemoved":
      return {
        ...state,
        targetFields: state.targetFields.filter((field) => field.id !== action.payload.id),
        mappings: state.mappings.filter((mapping) => mapping.targetFieldId !== action.payload.id)
      };
    case "mappingUpdated": {
      const mappings = state.mappings.filter(
        (mapping) => mapping.sourceFieldId !== action.payload.sourceFieldId
      );

      if (action.payload.targetFieldId) {
        mappings.push({
          sourceFieldId: action.payload.sourceFieldId,
          targetFieldId: action.payload.targetFieldId
        });
      }

      return { ...state, mappings };
    }
    case "mappingsLoaded":
      return { ...state, mappings: action.payload };
    case "templateNameChanged":
      return { ...state, templateName: action.payload };
    case "templateSelected": {
      const template = action.payload;

      return {
        ...state,
        selectedTemplateId: template?.id ?? "",
        templateName: template?.name ?? ""
      };
    }
    case "pasteResultsReceived":
      return {
        ...state,
        pasteResults: action.payload.results,
        pasteSummary: action.payload.summary
      };
    default:
      return state;
  }
}

let popupState = createInitialPopupState();
let embeddedMode = "all";
let embeddedContext = {
  title: "",
  url: ""
};
let storageSyncInitialized = false;

export function resetStorageSyncForTests() {
  storageSyncInitialized = false;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function dispatch(action) {
  popupState = reducePopupState(popupState, action);
  renderPopup();
}

function getRuntime() {
  return globalThis.chrome?.runtime;
}

function isWorkspacePage() {
  return window.location.pathname.endsWith("/manager.html");
}

function isEmbeddedWorkspace() {
  return isWorkspacePage() && window.self !== window.top;
}

async function getActiveTab() {
  const tabs = await globalThis.chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

export function canInjectContentScript(tab) {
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

async function injectContentScriptIntoTab(tab, chromeApi = globalThis.chrome) {
  if (!canInjectContentScript(tab)) {
    throw new Error("当前页面不允许注入插件脚本，请切换到普通网页后重试。");
  }

  await chromeApi.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content.runtime.js"]
  });
}

export async function sendMessageToTabWithBootstrap(tab, message, chromeApi = globalThis.chrome) {
  if (!tab?.id) {
    throw new Error("未找到当前活动页面。");
  }

  try {
    return await chromeApi.tabs.sendMessage(tab.id, message);
  } catch (error) {
    if (!isMissingReceiverError(error)) {
      throw error;
    }

    await injectContentScriptIntoTab(tab, chromeApi);
    return chromeApi.tabs.sendMessage(tab.id, message);
  }
}

async function sendMessageToActiveTab(message) {
  const tab = await getActiveTab();
  return sendMessageToTabWithBootstrap(tab, message);
}

function getSelectedTemplate(state = popupState) {
  return state.templates.find((entry) => entry.id === state.selectedTemplateId) ?? null;
}

function buildTargetFieldIndex(targetFields) {
  return new Map(targetFields.map((field) => [field.id, field]));
}

function buildExecutableMappings(state) {
  const targetIndex = buildTargetFieldIndex(state.targetFields);

  return state.mappings
    .map((mapping) => {
      const targetField = targetIndex.get(mapping.targetFieldId);

      if (!targetField) {
        return null;
      }

      return {
        ...mapping,
        selector: targetField.selector,
        targetField
      };
    })
    .filter(Boolean);
}

function deriveMappingsForSelectedTemplate(state, template, targetFields = state.targetFields) {
  if (!template) {
    return [];
  }

  return hydrateMappingsFromTemplate(template, state.sourceFields, targetFields);
}

function filterValidMappings(mappings, sourceFields, targetFields) {
  const sourceIds = new Set(sourceFields.map((field) => field.id));
  const targetIds = new Set(targetFields.map((field) => field.id));

  return (Array.isArray(mappings) ? mappings : []).filter(
    (mapping) => sourceIds.has(mapping.sourceFieldId) && targetIds.has(mapping.targetFieldId)
  );
}

export function resolveMappingsForRefresh(template, sourceFields, targetFields, storedMappings) {
  const validStoredMappings = filterValidMappings(storedMappings, sourceFields, targetFields);

  if (validStoredMappings.length) {
    return validStoredMappings;
  }

  if (!template) {
    return [];
  }

  return hydrateMappingsFromTemplate(template, sourceFields, targetFields);
}

function createStateSnapshot(overrides = {}) {
  return {
    ...popupState,
    ...overrides
  };
}

function getPageSignature(tab) {
  try {
    const url = new URL(tab?.url ?? "");
    return {
      hostname: url.hostname,
      pathname: url.pathname,
      titleKeywords: (tab?.title ?? "").split(/\s+/).filter(Boolean).slice(0, 6)
    };
  } catch {
    return null;
  }
}

function renderFieldList(container, fields, emptyText, mode = "default") {
  if (!container) {
    return;
  }

  if (!fields.length) {
    container.innerHTML = `<li class="empty">${emptyText}</li>`;
    return;
  }

  container.innerHTML = fields
    .map((field) => {
      const detail = field.value ?? `${field.controlType} • ${field.selector}`;

      if (mode === "source") {
        return `
          <li class="field-row">
            <div class="field-row__header">
              <label class="stack">
                <span>字段名称</span>
                <input data-source-rename-id="${escapeHtml(field.id)}" type="text" value="${escapeHtml(field.name)}" />
              </label>
              <button class="button button--danger" data-source-remove-id="${escapeHtml(field.id)}" type="button">删除</button>
            </div>
            <span>${escapeHtml(detail)}</span>
          </li>
        `;
      }

      if (mode === "target") {
        return `
          <li class="field-row">
            <div class="field-row__header">
              <strong>${escapeHtml(field.name ?? field.label)}</strong>
              <button class="button button--danger" data-target-remove-id="${escapeHtml(field.id)}" type="button">删除</button>
            </div>
            <span>${escapeHtml(detail)}</span>
          </li>
        `;
      }

      return `
        <li class="field-row">
          <strong>${escapeHtml(field.name ?? field.label)}</strong>
          <span>${escapeHtml(detail)}</span>
        </li>
      `;
    })
    .join("");
}

function renderMappings(container, state) {
  if (!container) {
    return;
  }

  if (!state.sourceFields.length) {
    container.innerHTML = `<li class="empty">请先提取 A 页字段。</li>`;
    return;
  }

  const mappingIndex = new Map(state.mappings.map((mapping) => [mapping.sourceFieldId, mapping.targetFieldId]));
  const options = state.targetFields
    .map((field) => `<option value="${escapeHtml(field.id)}">${escapeHtml(field.label)}</option>`)
    .join("");

  container.innerHTML = state.sourceFields
    .map((field) => {
      const selectedTargetId = mappingIndex.get(field.id) ?? "";
      const extractedValue = String(field.value ?? "").trim();
      const extractedValueText = extractedValue ? `已提取：${extractedValue}` : "未提取到值";
      const extractedValueClass = extractedValue
        ? "mapping-row__source-value"
        : "mapping-row__source-value mapping-row__source-value--empty";
      return `
        <li class="mapping-row">
          <label>
            <span>${escapeHtml(field.name)}</span>
            <span class="${extractedValueClass}">${escapeHtml(extractedValueText)}</span>
            <select data-source-field-id="${escapeHtml(field.id)}">
              <option value="">选择目标字段</option>
              ${options}
            </select>
          </label>
        </li>
      `;
    })
    .join("");

  for (const select of container.querySelectorAll("select[data-source-field-id]")) {
    const sourceFieldId = select.getAttribute("data-source-field-id");
    select.value = mappingIndex.get(sourceFieldId) ?? "";
    select.addEventListener("change", async (event) => {
      const targetFieldId = event.target.value;
      dispatch({
        type: "mappingUpdated",
        payload: { sourceFieldId, targetFieldId }
      });
      await saveCurrentMappings(popupState.mappings);
    });
  }
}

function renderTemplates(selectNode, state) {
  if (!selectNode) {
    return;
  }

  const options = state.templates
    .map((template) => `<option value="${escapeHtml(template.id)}">${escapeHtml(template.name)}</option>`)
    .join("");

  selectNode.innerHTML = `<option value="">新建模板</option>${options}`;
  selectNode.value = state.selectedTemplateId;
}

function renderResults(container, summary) {
  if (!container) {
    return;
  }

  if (!summary) {
    container.innerHTML = `<li class="empty">粘贴结果会显示在这里。</li>`;
    return;
  }

  container.innerHTML = `
    <li class="result-row">
      <strong>成功</strong>
      <span>${summary.successCount}</span>
    </li>
    <li class="result-row">
      <strong>失败</strong>
      <span>${summary.failureCount}</span>
    </li>
  `;
}

function renderPopup() {
  const statusNode = document.querySelector("#status-text");
  const captureModeNode = document.querySelector("#capture-mode-text");
  const sourceList = document.querySelector("#source-fields");
  const targetList = document.querySelector("#target-fields");
  const mappingList = document.querySelector("#mapping-list");
  const templateNameInput = document.querySelector("#template-name");
  const templateSelect = document.querySelector("#template-select");
  const resultsList = document.querySelector("#results-list");
  const pageContextNode = document.querySelector("#workspace-page-context");
  const subtitleNode = document.querySelector("#workspace-subtitle");
  const modeBadgeNode = document.querySelector("#workspace-mode-badge");
  const startExtractButton = document.querySelector("#start-extract");
  const extractTemplateButton = document.querySelector("#extract-template-source");
  const startTargetButton = document.querySelector("#scan-targets");

  if (statusNode) {
    statusNode.textContent = popupState.status;
  }

  if (captureModeNode) {
    const captureLabel =
      popupState.captureMode === "source"
        ? "当前提取模式：A"
        : popupState.captureMode === "target"
          ? "当前提取模式：B"
          : "当前提取模式：未开始";
    captureModeNode.textContent = captureLabel;
  }

  if (templateNameInput) {
    templateNameInput.value = popupState.templateName;
  }

  if (pageContextNode) {
    pageContextNode.textContent = embeddedContext.title || embeddedContext.url || "";
  }

  if (subtitleNode && isEmbeddedWorkspace()) {
    subtitleNode.textContent =
      embeddedMode === "map"
        ? "检查 B 页字段映射，并把 A 页值粘贴到当前页面。"
        : "选择模板后，可手动提取或按模板提取当前 A 页字段。";
  }

  if (modeBadgeNode) {
    modeBadgeNode.textContent = embeddedMode === "map" ? "当前模式：映射 B" : "当前模式：提取 A";
  }

  if (startExtractButton) {
    startExtractButton.textContent = popupState.captureMode === "source" ? "手动提取中" : "手动提取 A";
    startExtractButton.classList.toggle("button--active", popupState.captureMode === "source");
  }

  if (extractTemplateButton) {
    extractTemplateButton.disabled = !popupState.selectedTemplateId;
  }

  if (startTargetButton) {
    startTargetButton.textContent = popupState.captureMode === "target" ? "提取中 B" : "提取 B 页字段";
    startTargetButton.classList.toggle("button--active", popupState.captureMode === "target");
  }

  renderFieldList(sourceList, popupState.sourceFields, "暂未提取任何 A 页字段。", "source");
  renderFieldList(targetList, popupState.targetFields, "暂未提取任何 B 页字段。", "target");
  renderMappings(mappingList, popupState);
  renderTemplates(templateSelect, popupState);
  renderResults(resultsList, popupState.pasteSummary);
  applyPanelModeVisibility();

  for (const input of document.querySelectorAll("input[data-source-rename-id]")) {
    input.addEventListener("change", async (event) => {
      const id = event.target.getAttribute("data-source-rename-id");
      const name = event.target.value.trim() || "字段";

      dispatch({ type: "sourceFieldRenamed", payload: { id, name } });
      await saveCurrentSourceFields(popupState.sourceFields);
    });
  }

  for (const button of document.querySelectorAll("button[data-source-remove-id]")) {
    button.addEventListener("click", async (event) => {
      const id = event.currentTarget.getAttribute("data-source-remove-id");
      dispatch({ type: "sourceFieldRemoved", payload: { id } });
      await saveCurrentSourceFields(popupState.sourceFields);
      await saveCurrentMappings(popupState.mappings);
    });
  }

  for (const button of document.querySelectorAll("button[data-target-remove-id]")) {
    button.addEventListener("click", async (event) => {
      const id = event.currentTarget.getAttribute("data-target-remove-id");
      dispatch({ type: "targetFieldRemoved", payload: { id } });
      await saveCurrentTargetFields(popupState.targetFields);
      await saveCurrentMappings(popupState.mappings);
    });
  }
}

function applyPanelModeVisibility() {
  for (const panel of document.querySelectorAll("[data-panel-mode]")) {
    const panelMode = panel.getAttribute("data-panel-mode");
    const visible =
      embeddedMode === "all" ||
      panelMode === "shared" ||
      panelMode === embeddedMode;

    panel.style.display = visible ? "" : "none";
  }
}

async function refreshStoredState() {
  const [templates, sourceFields, targetFields, mappings, currentTemplateId] = await Promise.all([
    loadTemplates(),
    loadCurrentSourceFields(),
    loadCurrentTargetFields(),
    loadCurrentMappings(),
    loadCurrentTemplateId()
  ]);

  dispatch({ type: "templatesLoaded", payload: templates });
  dispatch({ type: "sourceFieldsLoaded", payload: sourceFields });
  dispatch({ type: "targetFieldsScanned", payload: targetFields });

  if (currentTemplateId) {
    const template = templates.find((entry) => entry.id === currentTemplateId) ?? null;
    dispatch({ type: "templateSelected", payload: template });
    const resolvedMappings = resolveMappingsForRefresh(template, sourceFields, targetFields, mappings);
    dispatch({ type: "mappingsLoaded", payload: resolvedMappings });
    return;
  }

  dispatch({ type: "templateSelected", payload: null });
  dispatch({ type: "mappingsLoaded", payload: mappings });
}

export function setupStorageSync(refreshStoredStateFn, chromeApi = globalThis.chrome) {
  const onChanged = chromeApi?.storage?.onChanged;

  if (storageSyncInitialized || !onChanged?.addListener || typeof refreshStoredStateFn !== "function") {
    return;
  }

  onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") {
      return;
    }

    const shouldRefresh =
      STORAGE_KEYS.templates in changes ||
      STORAGE_KEYS.currentTemplateId in changes ||
      STORAGE_KEYS.currentSourceFields in changes ||
      STORAGE_KEYS.currentTargetFields in changes ||
      STORAGE_KEYS.currentMappings in changes;

    if (shouldRefresh) {
      Promise.resolve(refreshStoredStateFn()).catch((error) => {
        dispatch({ type: "statusChanged", payload: error.message });
      });
    }
  });

  storageSyncInitialized = true;
}

async function handleStartExtracting() {
  await sendMessageToActiveTab({ type: "page-field-mapper/start-extraction" });
  dispatch({ type: "captureModeChanged", payload: "source" });
  dispatch({ type: "statusChanged", payload: "已开启手动提取，请点击 A 页上的字段。" });

  if (!isWorkspacePage()) {
    window.close();
  }
}

async function handleStartTargetExtracting() {
  await sendMessageToActiveTab({ type: "page-field-mapper/start-target-extraction" });
  dispatch({ type: "captureModeChanged", payload: "target" });
  dispatch({ type: "statusChanged", payload: "已开启 B 页字段提取，请点击目标输入框。" });

  if (!isWorkspacePage()) {
    window.close();
  }
}

async function handleExtractTemplateSourceFields() {
  const template = getSelectedTemplate();

  if (!template) {
    dispatch({ type: "statusChanged", payload: "请先选择模板。" });
    return;
  }

  const sourceRules = getTemplateSourceRules(template);

  if (!sourceRules.length) {
    dispatch({ type: "statusChanged", payload: "当前模板没有可用的 A 页提取规则。" });
    return;
  }

  dispatch({ type: "statusChanged", payload: "正在按模板提取 A 页字段..." });

  const response = await sendMessageToActiveTab({
    type: "page-field-mapper/extract-source-fields-from-template",
    payload: {
      sourceRules
    }
  });

  const sourceFields = response?.payload ?? [];
  await saveCurrentSourceFields(sourceFields);
  dispatch({ type: "sourceFieldsLoaded", payload: sourceFields });

  const hydratedMappings = deriveMappingsForSelectedTemplate(
    createStateSnapshot({ sourceFields }),
    template,
    popupState.targetFields
  );

  await saveCurrentMappings(hydratedMappings);
  dispatch({ type: "mappingsLoaded", payload: hydratedMappings });
  dispatch({ type: "captureModeChanged", payload: "idle" });
  dispatch({
    type: "statusChanged",
    payload: `已按模板提取 ${sourceFields.length}/${sourceRules.length} 个 A 页字段。`
  });
}

async function handleSaveTemplate() {
  const tab = await getActiveTab();
  const template = createTemplateRecord({
    name: popupState.templateName,
    sourceFields: popupState.sourceFields,
    mappings: popupState.mappings,
    targetFields: popupState.targetFields,
    targetPageSignature: getPageSignature(tab)
  });
  const validation = validateMappingTemplate(template);

  if (!validation.valid) {
    dispatch({ type: "statusChanged", payload: validation.errors[0] });
    return;
  }

  const nextTemplates = popupState.templates
    .filter((entry) => entry.id !== popupState.selectedTemplateId)
    .concat(template);

  await saveTemplates(nextTemplates);
  await saveCurrentTemplateId(template.id);
  dispatch({ type: "templatesLoaded", payload: nextTemplates });
  dispatch({ type: "templateSelected", payload: template });
  dispatch({ type: "statusChanged", payload: "模板已保存。" });
}

async function handleApplyMappings() {
  const executableMappings = buildExecutableMappings(popupState);

  dispatch({ type: "statusChanged", payload: "正在粘贴到 B 页..." });

  const response = await sendMessageToActiveTab({
    type: "page-field-mapper/apply-mappings",
    payload: {
      mappings: executableMappings,
      sourceFields: popupState.sourceFields
    }
  });

  const results = response?.payload ?? [];
  const summary = summarizePasteResults(results);

  dispatch({ type: "pasteResultsReceived", payload: { results, summary } });
  dispatch({ type: "statusChanged", payload: "粘贴完成。" });
}

async function handleClearSourceFields() {
  await saveCurrentSourceFields([]);
  await saveCurrentMappings([]);
  dispatch({ type: "sourceFieldsLoaded", payload: [] });
  dispatch({ type: "mappingsLoaded", payload: [] });
  dispatch({ type: "statusChanged", payload: "已清空 A 页字段。" });
}

async function handleOpenWorkspace() {
  const url = globalThis.chrome.runtime.getURL("manager.html");
  await globalThis.chrome.tabs.create({ url });
}

async function setupPopup() {
  const app = document.querySelector("#app");

  if (!app || !globalThis.chrome?.tabs) {
    return;
  }

  await refreshStoredState();
  setupStorageSync(refreshStoredState);
  applyPanelModeVisibility();

  document.querySelector("#start-extract")?.addEventListener("click", () => {
    handleStartExtracting().catch((error) => {
      dispatch({ type: "statusChanged", payload: error.message });
    });
  });

  document.querySelector("#extract-template-source")?.addEventListener("click", () => {
    handleExtractTemplateSourceFields().catch((error) => {
      dispatch({ type: "statusChanged", payload: error.message });
    });
  });

  document.querySelector("#clear-source")?.addEventListener("click", () => {
    handleClearSourceFields().catch((error) => {
      dispatch({ type: "statusChanged", payload: error.message });
    });
  });

  document.querySelector("#scan-targets")?.addEventListener("click", () => {
    handleStartTargetExtracting().catch((error) => {
      dispatch({ type: "statusChanged", payload: error.message });
    });
  });

  document.querySelector("#save-template")?.addEventListener("click", () => {
    handleSaveTemplate().catch((error) => {
      dispatch({ type: "statusChanged", payload: error.message });
    });
  });

  document.querySelector("#paste-fields")?.addEventListener("click", () => {
    handleApplyMappings().catch((error) => {
      dispatch({ type: "statusChanged", payload: error.message });
    });
  });

  document.querySelector("#template-name")?.addEventListener("input", (event) => {
    dispatch({ type: "templateNameChanged", payload: event.target.value });
  });

  document.querySelector("#open-workspace")?.addEventListener("click", () => {
    handleOpenWorkspace().catch((error) => {
      dispatch({ type: "statusChanged", payload: error.message });
    });
  });

  document.querySelector("#template-select")?.addEventListener("change", async (event) => {
    const template = popupState.templates.find((entry) => entry.id === event.target.value);

    if (!template) {
      await saveCurrentTemplateId("");
      dispatch({ type: "templateSelected", payload: null });
      await saveCurrentMappings([]);
      dispatch({ type: "mappingsLoaded", payload: [] });
      return;
    }

    await saveCurrentTemplateId(template.id);
    dispatch({ type: "templateSelected", payload: template });
    const hydratedMappings = deriveMappingsForSelectedTemplate(popupState, template);
    dispatch({ type: "mappingsLoaded", payload: hydratedMappings });
    await saveCurrentMappings(hydratedMappings);
  });

  renderPopup();
}

window.addEventListener("message", (event) => {
  if (event.data?.type !== "page-field-mapper/set-mode") {
    if (event.data?.type === "page-field-mapper/sidebar-context") {
      embeddedContext = {
        title: event.data?.payload?.title ?? "",
        url: event.data?.payload?.url ?? ""
      };
      renderPopup();
    }

    return;
  }

  embeddedMode = event.data?.payload?.mode === "map" ? "map" : "extract";
  renderPopup();
});

if (isEmbeddedWorkspace()) {
  embeddedMode = "extract";
  document.body.classList.add("embedded-workspace");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    setupPopup().catch(() => {});
  });
} else {
  setupPopup().catch(() => {});
}
