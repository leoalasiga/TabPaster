(function installPageFieldMapperRuntime() {
  if (globalThis.__pageFieldMapperRuntimeBootstrapped) {
    return;
  }

  globalThis.__pageFieldMapperRuntimeBootstrapped = true;

  const SUPPORTED_INPUT_TYPES = new Set([
    "text",
    "email",
    "tel",
    "number",
    "search",
    "date",
    "checkbox",
    "radio"
  ]);
  const TEXT_LIKE_TYPES = new Set(["text", "email", "tel", "number", "search", "textarea"]);
  const BOOLEAN_TRUE_VALUES = new Set(["true", "yes", "checked", "1"]);
  const BOOLEAN_FALSE_VALUES = new Set(["false", "no", "unchecked", "0"]);
  const EXTRACTION_OVERLAY_ID = "page-field-mapper-extraction-overlay";
  const EXTRACTION_OUTLINE = "2px solid #1e7f5c";
  const SIDEBAR_ROOT_ID = "page-field-mapper-sidebar";
  const SIDEBAR_FRAME_ID = "page-field-mapper-sidebar-frame";
  const SIDEBAR_PREFERENCES_KEY = "pageFieldMapperSidebarPrefs";
  const DEFAULT_SIDEBAR_WIDTH = 460;
  const MIN_SIDEBAR_WIDTH = 360;
  const MAX_SIDEBAR_WIDTH = 760;

  let extractionSession = null;
  let sidebarState = {
    open: false,
    mode: "extract",
    root: null,
    frame: null,
    width: DEFAULT_SIDEBAR_WIDTH
  };

  function normalizeText(value) {
    return String(value ?? "").replace(/\s+/g, " ").trim();
  }

  function escapeAttributeSelectorValue(value) {
    return String(value ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  function escapeCssIdentifier(value) {
    if (globalThis.CSS && typeof globalThis.CSS.escape === "function") {
      return globalThis.CSS.escape(value);
    }

    return String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
  }

  function isLikelyValidationText(text) {
    return /不能为空|必填|请(?:输|选|填)|格式|错误|不正确|无效|校验/.test(text);
  }

  function createRuntimeId(prefix) {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return `${prefix}_${globalThis.crypto.randomUUID()}`;
    }

    return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  }

  function getElementSignature(element) {
    if (!(element instanceof Element)) {
      return "unknown";
    }

    const id = normalizeText(element.getAttribute("id"));

    if (id) {
      return `id:${id}`;
    }

    const name = normalizeText(element.getAttribute("name"));

    if (name) {
      return `name:${name}`;
    }

    const ariaLabel = normalizeText(element.getAttribute("aria-label"));

    if (ariaLabel) {
      return `aria:${ariaLabel}`;
    }

    const placeholder = normalizeText(element.getAttribute("placeholder"));

    if (placeholder) {
      return `placeholder:${placeholder}`;
    }

    return `tag:${element.tagName.toLowerCase()}`;
  }

  function buildLegacySourceFieldKey(element) {
    if (!(element instanceof Element)) {
      return "source:unknown";
    }

    return `source:${getElementSignature(element)}:${guessFieldName(element, "")}`;
  }

  function escapeAttributeValue(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  function getControlValue(element) {
    if (!(element instanceof Element)) {
      return "";
    }

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      if (element.type === "checkbox" || element.type === "radio") {
        return element.checked ? "true" : "false";
      }

      return normalizeText(element.value);
    }

    if (element instanceof HTMLSelectElement) {
      const selectedOption = element.selectedOptions && element.selectedOptions[0];
      return normalizeText((selectedOption && selectedOption.textContent) || element.value);
    }

    if (element instanceof HTMLElement && element.isContentEditable) {
      return normalizeText(element.innerText);
    }

    return "";
  }

  function getAssociatedControlFromLabel(labelElement) {
    if (!(labelElement instanceof HTMLLabelElement)) {
      return null;
    }

    if (labelElement.control instanceof Element) {
      return labelElement.control;
    }

    return labelElement.querySelector("input, textarea, select, [contenteditable='true']");
  }

  function parseSourceFieldKey(sourceKey) {
    const parts = String(sourceKey ?? "").split(":");

    if (parts.length < 4 || parts[0] !== "source") {
      return null;
    }

    return {
      signatureType: parts[1],
      signatureValue: parts.slice(2, -1).join(":"),
      label: parts[parts.length - 1] || ""
    };
  }

  function isMeaningfulTextElement(element) {
    if (!(element instanceof HTMLElement)) {
      return false;
    }

    const text = normalizeText(element.innerText || element.textContent || "");

    if (!text || text.length > 120) {
      return false;
    }

    return element.children.length === 0;
  }

  function hasInteractiveDescendant(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    return Boolean(element.querySelector("input, textarea, select, [contenteditable='true']"));
  }

  function getAncestorFieldLabel(element) {
    if (!(element instanceof Element)) {
      return "";
    }

    let branch = element;
    let current = element.parentElement;
    let depth = 0;

    while (current && current !== document.body && depth < 5) {
      const children = Array.from(current.children);
      const branchIndex = children.indexOf(branch);
      const siblingCandidates = children.slice(0, branchIndex).reverse().concat(children.slice(branchIndex + 1));

      for (const sibling of siblingCandidates) {
        if (hasInteractiveDescendant(sibling)) {
          continue;
        }

        const text = normalizeText(sibling.innerText || sibling.textContent || "");

        if (text && text.length <= 40 && !isLikelyValidationText(text)) {
          return text.replace(/[:：*＊]\s*$/, "").trim();
        }
      }

      branch = current;
      current = current.parentElement;
      depth += 1;
    }

    return "";
  }

  function isHiddenElement(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    if (element.hidden || element.getAttribute("aria-hidden") === "true") {
      return true;
    }

    const tagName = element.tagName.toLowerCase();
    return tagName === "script" || tagName === "style" || tagName === "noscript";
  }

  function collectVisibleText(node, chunks) {
    if (!node) {
      return;
    }

    if (node.nodeType === Node.TEXT_NODE) {
      const text = normalizeText(node.textContent);

      if (text) {
        chunks.push(text);
      }

      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE || isHiddenElement(node)) {
      return;
    }

    for (const child of node.childNodes) {
      collectVisibleText(child, chunks);
    }
  }

  function getNearbyText(element) {
    const parent = element.parentElement;

    if (!parent) {
      return "";
    }

    const parts = [];

    for (const child of parent.childNodes) {
      if (child === element) {
        continue;
      }

      if (child.nodeType === Node.TEXT_NODE) {
        const text = normalizeText(child.textContent);

        if (text && !isLikelyValidationText(text)) {
          parts.push(text);
        }
      }

      if (child.nodeType === Node.ELEMENT_NODE) {
        const text = normalizeText(child.textContent);

        if (text && !isLikelyValidationText(text)) {
          parts.push(text);
        }
      }
    }

    return parts.join(" ").trim();
  }

  function isUniqueSelectorForElement(selector, element) {
    if (!selector) {
      return false;
    }

    try {
      const matches = document.querySelectorAll(selector);
      return matches.length === 1 && matches[0] === element;
    } catch {
      return false;
    }
  }

  function buildUniqueSelectorSegment(element) {
    const tagName = element.tagName.toLowerCase();
    const inputType = normalizeText(element.getAttribute("type"));
    const placeholder = normalizeText(element.getAttribute("placeholder"));
    const ariaLabel = normalizeText(element.getAttribute("aria-label"));
    const nthOfType = element.parentElement
      ? Array.from(element.parentElement.children).filter((child) => child.tagName.toLowerCase() === tagName).indexOf(element) + 1
      : 1;

    if (placeholder) {
      return `${tagName}${inputType ? `[type="${escapeAttributeValue(inputType)}"]` : ""}[placeholder="${escapeAttributeValue(placeholder)}"]`;
    }

    if (ariaLabel) {
      return `${tagName}[aria-label="${escapeAttributeValue(ariaLabel)}"]`;
    }

    return `${tagName}:nth-of-type(${nthOfType})`;
  }

  function deriveVisibleText(element) {
    const controlValue = getControlValue(element);

    if (controlValue) {
      return controlValue;
    }

    const chunks = [];
    collectVisibleText(element, chunks);
    return normalizeText(chunks.join(" "));
  }

  function resolveExtractionTarget(element) {
    if (!(element instanceof Element)) {
      return null;
    }

    const directControl = element.closest("input, textarea, select, [contenteditable='true']");

    if (directControl instanceof Element) {
      return directControl;
    }

    const label = element.closest("label");
    const labeledControl = getAssociatedControlFromLabel(label);

    if (labeledControl instanceof Element) {
      return labeledControl;
    }

    let current = element;
    let depth = 0;

    while (current instanceof Element && current !== document.body && depth < 4) {
      const controls = Array.from(
        current.querySelectorAll("input, textarea, select, [contenteditable='true']")
      );

      if (controls.length === 1) {
        return controls[0];
      }

      if (controls.length > 1) {
        return null;
      }

      current = current.parentElement;
      depth += 1;
    }

    return isMeaningfulTextElement(element) ? element : null;
  }

  function isOverlayElement(element) {
    return element instanceof Element && Boolean(element.closest(`[data-pfm-role="${EXTRACTION_OVERLAY_ID}"]`));
  }

  function clearHighlightedElement() {
    if (extractionSession && extractionSession.highlightedElement instanceof HTMLElement) {
      extractionSession.highlightedElement.style.outline = extractionSession.previousOutline || "";
      extractionSession.highlightedElement.style.outlineOffset = extractionSession.previousOutlineOffset || "";
    }

    if (extractionSession) {
      extractionSession.highlightedElement = null;
      extractionSession.previousOutline = "";
      extractionSession.previousOutlineOffset = "";
    }
  }

  function highlightElement(element) {
    if (!(element instanceof HTMLElement)) {
      clearHighlightedElement();
      return;
    }

    if (extractionSession && extractionSession.highlightedElement === element) {
      return;
    }

    clearHighlightedElement();

    if (!extractionSession) {
      return;
    }

    extractionSession.highlightedElement = element;
    extractionSession.previousOutline = element.style.outline;
    extractionSession.previousOutlineOffset = element.style.outlineOffset;
    element.style.outline = EXTRACTION_OUTLINE;
    element.style.outlineOffset = "2px";
  }

  function updateOverlayStatus(text) {
    const statusNode = extractionSession && extractionSession.overlay && extractionSession.overlay.querySelector("[data-pfm-status]");

    if (statusNode) {
      statusNode.textContent = text;
    }
  }

  function getCaptureStatusText(captureType) {
    if (captureType === "target") {
      return "目标字段提取已开启，点击页面 B 的输入框、下拉框或勾选框，按 Esc 退出。";
    }

    return "提取模式已开启，点击字段即可提取，按 Esc 退出。";
  }

  function createExtractionOverlay(captureType) {
    const overlay = document.createElement("div");
    overlay.dataset.pfmRole = EXTRACTION_OVERLAY_ID;
    overlay.style.position = "fixed";
    overlay.style.top = "16px";
    overlay.style.right = "16px";
    overlay.style.zIndex = "2147483647";
    overlay.style.background = "rgba(22, 28, 36, 0.94)";
    overlay.style.color = "#ffffff";
    overlay.style.borderRadius = "12px";
    overlay.style.padding = "12px 14px";
    overlay.style.boxShadow = "0 12px 32px rgba(15, 23, 42, 0.28)";
    overlay.style.fontFamily = "system-ui, sans-serif";
    overlay.style.minWidth = "240px";
    overlay.style.maxWidth = "360px";

    const title = document.createElement("div");
    title.textContent = "页面字段映射助手";
    title.style.fontSize = "14px";
    title.style.fontWeight = "700";
    title.style.marginBottom = "4px";

    const status = document.createElement("div");
    status.dataset.pfmStatus = "true";
    status.textContent = getCaptureStatusText(captureType);
    status.style.fontSize = "12px";
    status.style.lineHeight = "1.4";
    status.style.color = "rgba(255,255,255,0.82)";
    status.style.marginBottom = "10px";

    const capturedList = document.createElement("div");
    capturedList.dataset.pfmCapturedList = "true";
    capturedList.style.display = "grid";
    capturedList.style.gap = "6px";
    capturedList.style.marginBottom = "10px";
    capturedList.style.maxHeight = "180px";
    capturedList.style.overflow = "auto";

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "结束提取";
    button.style.border = "0";
    button.style.borderRadius = "8px";
    button.style.background = "#1e7f5c";
    button.style.color = "#fff";
    button.style.padding = "8px 10px";
    button.style.cursor = "pointer";
    button.addEventListener("click", function () {
      endExtractionSession();
    });

    overlay.appendChild(title);
    overlay.appendChild(status);
    overlay.appendChild(capturedList);
    overlay.appendChild(button);

    document.documentElement.appendChild(overlay);
    return overlay;
  }

  function postModeToSidebarFrame() {
    if (!sidebarState.frame || !sidebarState.frame.contentWindow) {
      return;
    }

    sidebarState.frame.contentWindow.postMessage(
      {
        type: "page-field-mapper/set-mode",
        payload: { mode: sidebarState.mode }
      },
      "*"
    );

    sidebarState.frame.contentWindow.postMessage(
      {
        type: "page-field-mapper/sidebar-context",
        payload: {
          title: document.title,
          url: window.location.href
        }
      },
      "*"
    );
  }

  function saveSidebarPreferences() {
    if (!globalThis.chrome || !globalThis.chrome.storage || !globalThis.chrome.storage.local) {
      return;
    }

    globalThis.chrome.storage.local.set({
      [SIDEBAR_PREFERENCES_KEY]: {
        width: sidebarState.width,
        mode: sidebarState.mode
      }
    });
  }

  function loadSidebarPreferences() {
    if (!globalThis.chrome || !globalThis.chrome.storage || !globalThis.chrome.storage.local) {
      return;
    }

    globalThis.chrome.storage.local.get(SIDEBAR_PREFERENCES_KEY, function (result) {
      const preferences = (result && result[SIDEBAR_PREFERENCES_KEY]) || {};

      if (typeof preferences.width === "number") {
        sidebarState.width = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, preferences.width));

        if (sidebarState.root) {
          sidebarState.root.style.width = `${sidebarState.width}px`;
        }
      }

      if (preferences.mode === "map" || preferences.mode === "extract") {
        setSidebarMode(preferences.mode);
      }
    });
  }

  function setSidebarMode(mode) {
    sidebarState.mode = mode === "map" ? "map" : "extract";

    if (sidebarState.root) {
      for (const button of sidebarState.root.querySelectorAll("[data-pfm-sidebar-mode]")) {
        const active = button.getAttribute("data-pfm-sidebar-mode") === sidebarState.mode;
        button.style.background = active ? "#1e7f5c" : "#ffffff";
        button.style.color = active ? "#ffffff" : "#1f2933";
        button.style.borderColor = active ? "#1e7f5c" : "#d9cbb2";
      }
    }

    postModeToSidebarFrame();
    saveSidebarPreferences();
  }

  function setSidebarWidth(width) {
    sidebarState.width = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, width));

    if (sidebarState.root) {
      sidebarState.root.style.width = `${sidebarState.width}px`;
    }
  }

  function beginSidebarResize(startEvent) {
    startEvent.preventDefault();

    function handlePointerMove(event) {
      setSidebarWidth(window.innerWidth - event.clientX);
    }

    function handlePointerUp() {
      document.removeEventListener("mousemove", handlePointerMove, true);
      document.removeEventListener("mouseup", handlePointerUp, true);
      saveSidebarPreferences();
    }

    document.addEventListener("mousemove", handlePointerMove, true);
    document.addEventListener("mouseup", handlePointerUp, true);
  }

  function createSidebarShell() {
    const root = document.createElement("div");
    root.id = SIDEBAR_ROOT_ID;
    root.dataset.pfmSidebar = "true";
    root.style.position = "fixed";
    root.style.top = "0";
    root.style.right = "0";
    root.style.width = `${sidebarState.width}px`;
    root.style.height = "100vh";
    root.style.zIndex = "2147483646";
    root.style.background = "#f3efe6";
    root.style.borderLeft = "1px solid #d9cbb2";
    root.style.boxShadow = "-12px 0 30px rgba(15, 23, 42, 0.18)";
    root.style.display = "grid";
    root.style.gridTemplateRows = "auto auto 1fr";

    const resizeHandle = document.createElement("div");
    resizeHandle.setAttribute("data-pfm-sidebar-resize", "true");
    resizeHandle.style.position = "absolute";
    resizeHandle.style.left = "0";
    resizeHandle.style.top = "0";
    resizeHandle.style.width = "8px";
    resizeHandle.style.height = "100%";
    resizeHandle.style.cursor = "ew-resize";
    resizeHandle.style.transform = "translateX(-50%)";
    resizeHandle.addEventListener("mousedown", beginSidebarResize);

    const header = document.createElement("div");
    header.style.display = "flex";
    header.style.justifyContent = "space-between";
    header.style.alignItems = "center";
    header.style.padding = "14px 16px 10px";
    header.style.background = "#efe4cf";
    header.style.borderBottom = "1px solid #d9cbb2";

    const titleWrap = document.createElement("div");
    const title = document.createElement("div");
    title.textContent = "页面字段映射助手";
    title.style.font = "700 18px/1.2 system-ui, sans-serif";
    const subtitle = document.createElement("div");
    subtitle.textContent = "当前页面侧栏";
    subtitle.style.font = "12px/1.4 system-ui, sans-serif";
    subtitle.style.color = "#52606d";
    const pageInfo = document.createElement("div");
    pageInfo.setAttribute("data-pfm-sidebar-page", "true");
    pageInfo.textContent = document.title || window.location.hostname;
    pageInfo.style.font = "12px/1.4 system-ui, sans-serif";
    pageInfo.style.color = "#1e7f5c";
    pageInfo.style.marginTop = "4px";
    titleWrap.appendChild(title);
    titleWrap.appendChild(subtitle);
    titleWrap.appendChild(pageInfo);

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.textContent = "×";
    closeButton.style.border = "0";
    closeButton.style.background = "transparent";
    closeButton.style.fontSize = "28px";
    closeButton.style.cursor = "pointer";
    closeButton.style.lineHeight = "1";
    closeButton.addEventListener("click", function () {
      toggleSidebar(false);
    });

    header.appendChild(titleWrap);
    header.appendChild(closeButton);

    const tabs = document.createElement("div");
    tabs.style.display = "grid";
    tabs.style.gridTemplateColumns = "1fr 1fr";
    tabs.style.gap = "10px";
    tabs.style.padding = "12px 16px";
    tabs.style.background = "#f8f2e7";
    tabs.style.borderBottom = "1px solid #e5d8bf";

    const extractButton = document.createElement("button");
    extractButton.type = "button";
    extractButton.textContent = "提取 A";
    extractButton.dataset.pfmSidebarMode = "extract";
    extractButton.className = "pfm-mode-button";
    extractButton.style.border = "1px solid #d9cbb2";
    extractButton.style.borderRadius = "10px";
    extractButton.style.padding = "10px 12px";
    extractButton.style.cursor = "pointer";
    extractButton.addEventListener("click", function () {
      setSidebarMode("extract");
    });

    const mapButton = document.createElement("button");
    mapButton.type = "button";
    mapButton.textContent = "映射 B";
    mapButton.dataset.pfmSidebarMode = "map";
    mapButton.className = "pfm-mode-button";
    mapButton.style.border = "1px solid #d9cbb2";
    mapButton.style.borderRadius = "10px";
    mapButton.style.padding = "10px 12px";
    mapButton.style.cursor = "pointer";
    mapButton.addEventListener("click", function () {
      setSidebarMode("map");
    });

    tabs.appendChild(extractButton);
    tabs.appendChild(mapButton);

    const frame = document.createElement("iframe");
    frame.id = SIDEBAR_FRAME_ID;
    frame.src = globalThis.chrome.runtime.getURL("manager.html");
    frame.style.width = "100%";
    frame.style.height = "100%";
    frame.style.border = "0";
    frame.style.background = "#f3efe6";
    frame.addEventListener("load", function () {
      postModeToSidebarFrame();
    });

    root.appendChild(header);
    root.appendChild(tabs);
    root.appendChild(frame);
    root.appendChild(resizeHandle);

    document.documentElement.appendChild(root);
    sidebarState.root = root;
    sidebarState.frame = frame;
    setSidebarMode(sidebarState.mode);
    loadSidebarPreferences();
  }

  function toggleSidebar(forceOpen) {
    const shouldOpen = typeof forceOpen === "boolean" ? forceOpen : !sidebarState.open;

    if (!sidebarState.root) {
      createSidebarShell();
    }

    sidebarState.open = shouldOpen;
    sidebarState.root.style.display = shouldOpen ? "grid" : "none";

    if (shouldOpen) {
      postModeToSidebarFrame();
    }
  }

  function renderCapturedFields() {
    const listNode =
      extractionSession &&
      extractionSession.overlay &&
      extractionSession.overlay.querySelector("[data-pfm-captured-list]");

    if (!listNode) {
      return;
    }

    const fields = extractionSession.capturedFields || [];

    if (!fields.length) {
      listNode.innerHTML = '<div style="font-size:12px;color:rgba(255,255,255,0.65);">还没有采集字段</div>';
      return;
    }

    listNode.innerHTML = fields
      .slice(-6)
      .map(function (field) {
        const name = String(field.name || field.label || "字段")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        const value = String(field.value || field.selector || field.controlType || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");

        return (
          '<div style="padding:8px 10px;border-radius:8px;background:rgba(255,255,255,0.08);">' +
          '<div style="font-size:12px;font-weight:700;margin-bottom:4px;">' +
          name +
          "</div>" +
          '<div style="font-size:12px;line-height:1.4;color:rgba(255,255,255,0.82);white-space:pre-wrap;word-break:break-word;">' +
          value +
          "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  function rememberCapturedField(field) {
    if (!extractionSession) {
      return;
    }

    const fields = extractionSession.capturedFields || [];
    const existingIndex = fields.findIndex(function (entry) {
      if (field.sourceKey && entry.sourceKey) {
        return entry.sourceKey === field.sourceKey;
      }

      if (field.targetKey && entry.targetKey) {
        return entry.targetKey === field.targetKey;
      }

      return entry.id === field.id;
    });

    if (existingIndex >= 0) {
      fields.splice(existingIndex, 1, field);
    } else {
      fields.push(field);
    }

    extractionSession.capturedFields = fields;
    renderCapturedFields();
  }

  function getElementLabel(element) {
    const id = element.getAttribute("id");

    if (id) {
      const label = document.querySelector(`label[for="${escapeAttributeValue(id)}"]`);

      if (label) {
        return normalizeText(label.textContent);
      }
    }

    const wrappedLabel = element.closest("label");

    if (wrappedLabel) {
      return normalizeText(wrappedLabel.textContent);
    }

    return "";
  }

  function getNearbyText(element) {
    const parent = element.parentElement;

    if (!parent) {
      return "";
    }

    const parts = [];

    for (const child of parent.childNodes) {
      if (child === element) {
        continue;
      }

      if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.ELEMENT_NODE) {
        const text = normalizeText(child.textContent);

        if (text) {
          parts.push(text);
        }
      }
    }

    return parts.join(" ").trim();
  }

  function extractFieldHints(element) {
    return {
      label: getElementLabel(element) || getAncestorFieldLabel(element),
      placeholder: normalizeText(element && element.getAttribute ? element.getAttribute("placeholder") : ""),
      name: normalizeText(element && element.getAttribute ? element.getAttribute("name") : ""),
      ariaLabel: normalizeText(element && element.getAttribute ? element.getAttribute("aria-label") : ""),
      nearbyText: getNearbyText(element)
    };
  }

  function guessFieldName(element, value) {
    const hints = extractFieldHints(element);
    const ancestorLabel = getAncestorFieldLabel(element);
    const candidate =
      hints.label ||
      ancestorLabel ||
      hints.nearbyText ||
      hints.placeholder ||
      hints.ariaLabel ||
      hints.name ||
      value;

    return normalizeText(candidate) || "字段";
  }

  function isSupportedControl(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    const tagName = element.tagName.toLowerCase();

    if (tagName === "textarea" || tagName === "select") {
      return true;
    }

    if (tagName !== "input") {
      return false;
    }

    const inputType = (element.getAttribute("type") || "text").toLowerCase();
    return SUPPORTED_INPUT_TYPES.has(inputType);
  }

  function isSearchableSelectElement(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    const role = normalizeText(element.getAttribute("role")).toLowerCase();
    const hasListboxPopup = normalizeText(element.getAttribute("aria-haspopup")).toLowerCase() === "listbox";
    const hasPopupControls = Boolean(
      normalizeText(element.getAttribute("aria-controls")) || normalizeText(element.getAttribute("aria-owns"))
    );
    const className = normalizeText(element.getAttribute("class")).toLowerCase();
    const classLooksLikeSelect =
      className.includes("select") || className.includes("dropdown") || className.includes("picker");

    if (element.tagName.toLowerCase() === "select") {
      return element.hasAttribute("role") || element.getAttribute("data-searchable") === "true";
    }

    return role === "combobox" || hasListboxPopup || hasPopupControls || classLooksLikeSelect;
  }

  function getControlType(element) {
    if (!(element instanceof Element)) {
      return "";
    }

    const tagName = element.tagName.toLowerCase();

    if (tagName === "textarea") {
      return "textarea";
    }

    if (isSearchableSelectElement(element)) {
      return tagName === "select" ? "select" : "searchable-select";
    }

    if (tagName === "select") {
      return "select";
    }

    if (tagName !== "input") {
      return "";
    }

    const inputType = (element.getAttribute("type") || "text").toLowerCase();
    return SUPPORTED_INPUT_TYPES.has(inputType) ? inputType : "";
  }

  function buildFieldSelector(element) {
    if (!(element instanceof Element)) {
      return "";
    }

    const id = element.getAttribute("id");

    if (!element.isConnected) {
      if (id) {
        return `#${escapeCssIdentifier(id)}`;
      }

      const detachedName = element.getAttribute("name");

      if (detachedName) {
        return `${element.tagName.toLowerCase()}[name="${escapeAttributeValue(detachedName)}"]`;
      }
    }

    if (id) {
      const selector = `#${escapeCssIdentifier(id)}`;

      if (isUniqueSelectorForElement(selector, element)) {
        return selector;
      }
    }

    const name = element.getAttribute("name");

    if (name) {
      const selector = `${element.tagName.toLowerCase()}[name="${escapeAttributeValue(name)}"]`;

      if (isUniqueSelectorForElement(selector, element)) {
        return selector;
      }
    }

    const directSelector = buildUniqueSelectorSegment(element);

    if (isUniqueSelectorForElement(directSelector, element)) {
      return directSelector;
    }

    const segments = [buildUniqueSelectorSegment(element)];
    let current = element.parentElement;
    let depth = 0;

    while (current && current !== document.body && depth < 5) {
      const currentId = current.getAttribute("id");

      if (currentId) {
        segments.unshift(`#${escapeCssIdentifier(currentId)}`);
      } else {
        const tagName = current.tagName.toLowerCase();
        const nthOfType = current.parentElement
          ? Array.from(current.parentElement.children).filter((child) => child.tagName.toLowerCase() === tagName).indexOf(current) + 1
          : 1;

        segments.unshift(`${tagName}:nth-of-type(${nthOfType})`);
      }

      const selector = segments.join(" > ");

      if (isUniqueSelectorForElement(selector, element)) {
        return selector;
      }

      current = current.parentElement;
      depth += 1;
    }

    return segments.join(" > ") || element.tagName.toLowerCase();
  }

  function buildSourceFieldKey(element) {
    if (!(element instanceof Element)) {
      return "source:unknown";
    }

    const selector = buildFieldSelector(element);

    if (selector) {
      return `source:selector:${selector}:${guessFieldName(element, "")}`;
    }

    return buildLegacySourceFieldKey(element);
  }

  function buildTargetFieldKey(element) {
    if (!(element instanceof Element)) {
      return "target:unknown";
    }

    return `target:${buildFieldSelector(element)}:${guessFieldName(element, "")}`;
  }

  function dispatchInputEvents(element) {
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function dispatchMouseInteraction(element) {
    if (!(element instanceof Element)) {
      return;
    }

    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    }
  }

  function findPrototypeSetter(element, propertyName) {
    let current = Object.getPrototypeOf(element);

    while (current) {
      const descriptor = Object.getOwnPropertyDescriptor(current, propertyName);

      if (typeof descriptor?.set === "function") {
        return descriptor.set;
      }

      current = Object.getPrototypeOf(current);
    }

    return null;
  }

  function setFormControlProperty(element, propertyName, value) {
    const ownDescriptor = Object.getOwnPropertyDescriptor(element, propertyName);
    const prototypeSetter = findPrototypeSetter(element, propertyName);

    if (prototypeSetter && ownDescriptor?.set && ownDescriptor.set !== prototypeSetter) {
      prototypeSetter.call(element, value);
      return;
    }

    if (typeof ownDescriptor?.set === "function") {
      ownDescriptor.set.call(element, value);
      return;
    }

    if (prototypeSetter) {
      prototypeSetter.call(element, value);
      return;
    }

    element[propertyName] = value;
  }

  function findBySelector(selector) {
    if (!selector) {
      return null;
    }

    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  }

  function findAllBySelector(selector) {
    if (!selector) {
      return [];
    }

    try {
      return Array.from(document.querySelectorAll(selector));
    } catch {
      return [];
    }
  }

  function findSearchableSelectOptionCandidates(element) {
    if (!(element instanceof Element)) {
      return [];
    }

    const controlledIds = []
      .concat(String(element.getAttribute("aria-controls") || "").split(/\s+/))
      .concat(String(element.getAttribute("aria-owns") || "").split(/\s+/))
      .filter(Boolean);
    const scopedContainers = controlledIds
      .map((id) => document.getElementById(id))
      .filter((candidate) => candidate instanceof Element);
    const scopedCandidates = scopedContainers.flatMap((container) =>
      Array.from(
        container.querySelectorAll(
          '[role="option"], option, li, [data-value], .el-select-dropdown__item, .ant-select-item-option, .arco-select-option, .t-select-option, .n-base-select-option'
        )
      )
    );

    if (scopedCandidates.length) {
      return scopedCandidates;
    }

    return Array.from(
      document.querySelectorAll(
        '[role="option"], option, .el-select-dropdown__item, .ant-select-item-option, .arco-select-option, .t-select-option, .n-base-select-option'
      )
    );
  }

  function fillSearchableSelectValue(element, rawValue) {
    if (!(element instanceof Element)) {
      return { status: "not-found" };
    }

    const value = normalizeText(rawValue);

    if (!value) {
      return { status: "unsupported" };
    }

    element.focus && element.focus();
    dispatchMouseInteraction(element);

    if (!element.hasAttribute("readonly")) {
      setFormControlProperty(element, "value", value);
      dispatchInputEvents(element);
    }

    const matchingOption = findSearchableSelectOptionCandidates(element)
      .filter((candidate) => isElementVisible(candidate))
      .find((candidate) => normalizeText(candidate.textContent).toLowerCase() === value.toLowerCase());

    if (matchingOption) {
      dispatchMouseInteraction(matchingOption);

      if (
        getControlValue(element).toLowerCase() === value.toLowerCase() ||
        normalizeText(matchingOption.getAttribute("aria-selected")).toLowerCase() === "true"
      ) {
        return { status: "success" };
      }

      return { status: "success" };
    }

    return getControlValue(element).toLowerCase() === value.toLowerCase()
      ? { status: "success" }
      : { status: "no-match" };
  }

  function isElementVisible(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    if (element.hidden || element.getAttribute("aria-hidden") === "true") {
      return false;
    }

    if (typeof window.getComputedStyle === "function") {
      const style = window.getComputedStyle(element);

      if (style.display === "none" || style.visibility === "hidden") {
        return false;
      }
    }

    for (let current = element.parentElement; current; current = current.parentElement) {
      if (current.hidden || current.getAttribute("aria-hidden") === "true") {
        return false;
      }

      if (typeof window.getComputedStyle === "function") {
        const style = window.getComputedStyle(current);

        if (style.display === "none" || style.visibility === "hidden") {
          return false;
        }
      }
    }

    return true;
  }

  function isDialogLikeElement(element) {
    if (!(element instanceof Element)) {
      return false;
    }

    return Boolean(
      element.closest(
        [
          "dialog",
          '[role="dialog"]',
          '[role="alertdialog"]',
          ".modal",
          ".modal-shell",
          ".dialog",
          ".dialog-wrapper",
          ".el-dialog",
          ".el-dialog__wrapper",
          ".ant-modal",
          ".ant-modal-wrap",
          ".ivu-modal",
          ".ivu-modal-wrap",
          ".arco-modal",
          ".t-dialog",
          ".n-dialog",
          ".n-modal"
        ].join(", ")
      )
    );
  }

  function scoreCandidateAgainstHints(element, fieldRecord) {
    if (!(element instanceof Element)) {
      return Number.NEGATIVE_INFINITY;
    }

    const hints = extractFieldHints(element);
    const expected = (fieldRecord && fieldRecord.hints) || {};
    let score = 0;

    if (isElementVisible(element)) {
      score += 100;
    }

    if ((fieldRecord && fieldRecord.controlType) && getControlType(element) === fieldRecord.controlType) {
      score += 20;
    }

    if (expected.label && hints.label === expected.label) {
      score += 10;
    }

    if (expected.placeholder && hints.placeholder === expected.placeholder) {
      score += 8;
    }

    if (expected.name && hints.name === expected.name) {
      score += 6;
    }

    if (expected.ariaLabel && hints.ariaLabel === expected.ariaLabel) {
      score += 4;
    }

    if (expected.nearbyText && hints.nearbyText === expected.nearbyText) {
      score += 2;
    }

    return score;
  }

  function chooseBestTargetCandidate(candidates, fieldRecord) {
    if (!candidates.length) {
      return null;
    }

    return candidates
      .slice()
      .sort((left, right) => scoreCandidateAgainstHints(right, fieldRecord) - scoreCandidateAgainstHints(left, fieldRecord))[0];
  }

  function findTargetByHints(fieldRecord) {
    const candidates = Array.from(document.querySelectorAll("input, textarea, select")).filter(
      (element) => isSupportedControl(element) && getControlType(element) === fieldRecord.controlType
    );

    const matches = candidates.filter((element) => {
      const hints = extractFieldHints(element);
      const values = [hints.label, hints.placeholder, hints.name, hints.ariaLabel, hints.nearbyText]
        .filter(Boolean)
        .map((value) => value.toLowerCase());

      const expected = fieldRecord.hints || {};
      const probes = [
        expected.label,
        expected.placeholder,
        expected.name,
        expected.ariaLabel,
        expected.nearbyText
      ]
        .filter(Boolean)
        .map((value) => String(value).toLowerCase());

      return probes.some((probe) => values.includes(probe));
    });

    return chooseBestTargetCandidate(matches, fieldRecord);
  }

  function createSourceField(element, value) {
    return {
      id: createRuntimeId("src"),
      sourceKey: buildSourceFieldKey(element),
      name: guessFieldName(element, value),
      value,
      sourceUrl: window.location.href,
      sourceTitle: document.title,
      capturedAt: new Date().toISOString()
    };
  }

  function getSourceRuleCandidates(sourceRule, root) {
    const parsed = parseSourceFieldKey(sourceRule && sourceRule.sourceFieldKey);

    if (!parsed) {
      return [];
    }

    switch (parsed.signatureType) {
      case "id": {
        const match = root.getElementById && root.getElementById(parsed.signatureValue);
        return match ? [match] : [];
      }
      case "name":
        return Array.from(root.querySelectorAll(`[name="${escapeAttributeSelectorValue(parsed.signatureValue)}"]`));
      case "aria":
        return Array.from(
          root.querySelectorAll(`[aria-label="${escapeAttributeSelectorValue(parsed.signatureValue)}"]`)
        );
      case "placeholder":
        return Array.from(
          root.querySelectorAll(`[placeholder="${escapeAttributeSelectorValue(parsed.signatureValue)}"]`)
        );
      case "selector":
        return Array.from(root.querySelectorAll(parsed.signatureValue));
      case "tag":
        return Array.from(root.querySelectorAll(parsed.signatureValue));
      default:
        return [];
    }
  }

  function getFallbackSourceCandidates(root) {
    return Array.from(
      root.querySelectorAll(
        "input, textarea, select, [contenteditable='true'], button, a, span, div, td, th, li, p"
      )
    );
  }

  function createSourceFieldFromTemplateRule(element, sourceRule) {
    const value = deriveVisibleText(element);

    if (!value) {
      return null;
    }

    const field = createSourceField(element, value);
    const preferredName = normalizeText(sourceRule && sourceRule.sourceFieldName);

    if (preferredName) {
      field.name = preferredName;
    }

    return field;
  }

  function scoreSourceCandidate(element, sourceRule) {
    if (!(element instanceof Element)) {
      return Number.NEGATIVE_INFINITY;
    }

    let score = 0;
    const expectedName = normalizeText(sourceRule && sourceRule.sourceFieldName);

    if (isElementVisible(element)) {
      score += 100;
    }

    if (isDialogLikeElement(element)) {
      score += 20;
    }

    if (expectedName && guessFieldName(element, "") === expectedName) {
      score += 10;
    }

    if (isSupportedControl(element)) {
      score += 5;
    }

    return score;
  }

  function extractSourceFieldsFromTemplate(sourceRules, root) {
    const rules = Array.isArray(sourceRules) ? sourceRules : [];
    const searchRoot = root || document;

    return rules
      .map((sourceRule) => {
        const candidates = getSourceRuleCandidates(sourceRule, searchRoot).concat(getFallbackSourceCandidates(searchRoot));
        const seenElements = new Set();
        const matches = [];

        for (const [index, candidate] of candidates.entries()) {
          const resolvedCandidate = resolveExtractionTarget(candidate) || candidate;

          if (!(resolvedCandidate instanceof Element)) {
            continue;
          }

          if (seenElements.has(resolvedCandidate)) {
            continue;
          }

          seenElements.add(resolvedCandidate);

          const candidateKey = buildSourceFieldKey(resolvedCandidate);
          const legacyCandidateKey = buildLegacySourceFieldKey(resolvedCandidate);

          if (
            sourceRule &&
            sourceRule.sourceFieldKey &&
            candidateKey !== sourceRule.sourceFieldKey &&
            legacyCandidateKey !== sourceRule.sourceFieldKey
          ) {
            continue;
          }

          matches.push({
            element: resolvedCandidate,
            index,
            score: scoreSourceCandidate(resolvedCandidate, sourceRule)
          });
        }

        const bestMatch = matches
          .slice()
          .sort((left, right) => {
            if (right.score !== left.score) {
              return right.score - left.score;
            }

            return right.index - left.index;
          })[0];

        return bestMatch ? createSourceFieldFromTemplateRule(bestMatch.element, sourceRule) : null;
      })
      .filter(Boolean);
  }

  function createTargetField(element) {
    const hints = extractFieldHints(element);

    return {
      id: createRuntimeId("tgt"),
      targetKey: buildTargetFieldKey(element),
      label:
        hints.label ||
        hints.placeholder ||
        hints.ariaLabel ||
        hints.name ||
        hints.nearbyText ||
        guessFieldName(element, ""),
      controlType: getControlType(element),
      selector: buildFieldSelector(element),
      hints: hints,
      sourceUrl: window.location.href,
      sourceTitle: document.title,
      capturedAt: new Date().toISOString()
    };
  }

  function handleExtractionClick(event) {
    if (!extractionSession || !extractionSession.active) {
      return;
    }

    if (isOverlayElement(event.target)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const target =
      (extractionSession && extractionSession.highlightedElement) ||
      resolveExtractionTarget(event.target instanceof Element ? event.target : null);

    if (!target) {
      updateOverlayStatus("这个区域包含多个字段，请点具体的输入框、下拉框或单个值。");
      return;
    }

    if (extractionSession.captureType === "target") {
      if (!isSupportedControl(target)) {
        updateOverlayStatus("目标提取只支持输入框、下拉框和勾选框，请点更具体的字段。");
        return;
      }

      const field = createTargetField(target);
      rememberCapturedField(field);
      globalThis.chrome.runtime.sendMessage({
        type: "page-field-mapper/target-field-captured",
        payload: field
      });
      updateOverlayStatus(`已选中目标字段: ${field.label}`);
      return;
    }

    const value = deriveVisibleText(target);

    if (!value) {
      updateOverlayStatus("这个位置没有提取到明确字段，请点更具体的文字或输入框。");
      return;
    }

    const field = createSourceField(target, value);
    rememberCapturedField(field);
    globalThis.chrome.runtime.sendMessage({
      type: "page-field-mapper/source-field-captured",
      payload: field
    });
    updateOverlayStatus(`已提取: ${field.name}`);
  }

  function handleExtractionMouseMove(event) {
    if (!extractionSession || !extractionSession.active) {
      return;
    }

    const target = resolveExtractionTarget(event.target instanceof Element ? event.target : null);

    if (
      !target ||
      isOverlayElement(target) ||
      (extractionSession.captureType === "target" && !isSupportedControl(target))
    ) {
      clearHighlightedElement();
      return;
    }

    highlightElement(target);
  }

  function handleExtractionKeydown(event) {
    if (!extractionSession || !extractionSession.active) {
      return;
    }

    if (event.key === "Escape") {
      endExtractionSession();
    }
  }

  function beginCaptureSession(captureType) {
    if (extractionSession && extractionSession.active) {
      if (extractionSession.captureType === captureType) {
        return;
      }

      endExtractionSession();
    }

    extractionSession = {
      active: true,
      captureType: captureType,
      overlay: createExtractionOverlay(captureType),
      capturedFields: [],
      highlightedElement: null,
      previousOutline: "",
      previousOutlineOffset: ""
    };
    renderCapturedFields();
    document.addEventListener("mousemove", handleExtractionMouseMove, true);
    document.addEventListener("click", handleExtractionClick, true);
    document.addEventListener("keydown", handleExtractionKeydown, true);
  }

  function beginExtractionSession() {
    beginCaptureSession("source");
  }

  function beginTargetExtractionSession() {
    beginCaptureSession("target");
  }

  function endExtractionSession() {
    if (!extractionSession || !extractionSession.active) {
      return;
    }

    clearHighlightedElement();
    if (extractionSession.overlay && extractionSession.overlay.parentNode) {
      extractionSession.overlay.parentNode.removeChild(extractionSession.overlay);
    }
    document.removeEventListener("mousemove", handleExtractionMouseMove, true);
    document.removeEventListener("click", handleExtractionClick, true);
    document.removeEventListener("keydown", handleExtractionKeydown, true);
    extractionSession = null;
  }

  function scanTargetFields() {
    return Array.from(document.querySelectorAll("input, textarea, select"))
      .filter((element) => isSupportedControl(element))
      .map((element, index) => {
        const hints = extractFieldHints(element);

        return {
          id: createRuntimeId(`tgt${index}`),
          label:
            hints.label ||
            hints.placeholder ||
            hints.ariaLabel ||
            hints.name ||
            hints.nearbyText ||
            "未命名字段",
          controlType: getControlType(element),
          selector: buildFieldSelector(element),
          hints
        };
      });
  }

  function fillFieldValue(element, fieldRecord, rawValue) {
    if (!(element instanceof Element)) {
      return { status: "not-found" };
    }

    const controlType = (fieldRecord && fieldRecord.controlType) || getControlType(element);
    const value = normalizeText(rawValue);

    if (TEXT_LIKE_TYPES.has(controlType)) {
      setFormControlProperty(element, "value", value);
      dispatchInputEvents(element);
      return { status: "success" };
    }

    if (controlType === "select") {
      const options = Array.from(element.options);
      const match =
        options.find((option) => normalizeText(option.textContent).toLowerCase() === value.toLowerCase()) ||
        options.find((option) => normalizeText(option.value).toLowerCase() === value.toLowerCase());

      if (!match) {
        return { status: "no-match" };
      }

      setFormControlProperty(element, "value", match.value);
      dispatchInputEvents(element);
      return { status: "success" };
    }

    if (controlType === "searchable-select") {
      return fillSearchableSelectValue(element, value);
    }

    if (controlType === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return { status: "unsupported" };
      }

      setFormControlProperty(element, "value", value);
      dispatchInputEvents(element);
      return { status: "success" };
    }

    if (controlType === "checkbox") {
      const lowered = value.toLowerCase();

      if (BOOLEAN_TRUE_VALUES.has(lowered)) {
        setFormControlProperty(element, "checked", true);
        dispatchInputEvents(element);
        return { status: "success" };
      }

      if (BOOLEAN_FALSE_VALUES.has(lowered)) {
        setFormControlProperty(element, "checked", false);
        dispatchInputEvents(element);
        return { status: "success" };
      }

      return { status: "unsupported" };
    }

    if (controlType === "radio") {
      const candidates = document.querySelectorAll(`input[type="radio"][name="${element.name}"]`);
      const match = Array.from(candidates).find((candidate) => {
        const candidateLabel = candidate.closest("label") ? candidate.closest("label").textContent : "";
        return normalizeText(candidateLabel).toLowerCase() === value.toLowerCase();
      });

      if (!match) {
        return { status: "no-match" };
      }

      setFormControlProperty(match, "checked", true);
      dispatchInputEvents(match);
      return { status: "success" };
    }

    return { status: "unsupported" };
  }

  function applyMappings(mappings, sourceFields) {
    return mappings.map((mapping) => {
      const sourceField = sourceFields.find((field) => field.id === mapping.sourceFieldId);

      if (!sourceField) {
        return {
          targetFieldId: mapping.targetFieldId,
          status: "missing-source"
        };
      }

      const fieldRecord = mapping.targetField || {
        controlType: mapping.controlType,
        hints: mapping.hints || {},
        selector: mapping.selector || mapping.targetSelector
      };
      const selectorMatches = findAllBySelector(mapping.selector || mapping.targetSelector).filter((element) =>
        isSupportedControl(element)
      );
      const targetElement =
        chooseBestTargetCandidate(selectorMatches, fieldRecord) ||
        findBySelector(mapping.selector || mapping.targetSelector) ||
        findTargetByHints(fieldRecord || {});

      const result = fillFieldValue(targetElement, fieldRecord, sourceField.value);

      return {
        targetFieldId: mapping.targetFieldId,
        sourceFieldId: mapping.sourceFieldId,
        status: result.status
      };
    });
  }

  globalThis.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== "string") {
      return false;
    }

    if (message.type === "page-field-mapper/start-extraction") {
      beginExtractionSession();
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "page-field-mapper/start-target-extraction") {
      beginTargetExtractionSession();
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "page-field-mapper/toggle-sidebar") {
      toggleSidebar();
      sendResponse({ ok: true, payload: { open: sidebarState.open, mode: sidebarState.mode } });
      return false;
    }

    if (message.type === "page-field-mapper/stop-extraction") {
      endExtractionSession();
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "page-field-mapper/scan-target-fields") {
      sendResponse({ ok: true, payload: scanTargetFields() });
      return false;
    }

    if (message.type === "page-field-mapper/extract-source-fields-from-template") {
      sendResponse({
        ok: true,
        payload: extractSourceFieldsFromTemplate((message.payload && message.payload.sourceRules) || [])
      });
      return false;
    }

    if (message.type === "page-field-mapper/apply-mappings") {
      sendResponse({
        ok: true,
        payload: applyMappings(
          (message.payload && message.payload.mappings) || [],
          (message.payload && message.payload.sourceFields) || []
        )
      });
      return false;
    }

    return false;
  });
})();
