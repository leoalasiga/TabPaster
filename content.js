import {
  buildFieldSelector,
  extractFieldHints,
  getControlType,
  isSupportedControl
} from "./lib/selectors.js";

const TEXT_LIKE_TYPES = new Set(["text", "email", "tel", "number", "search", "textarea"]);
const BOOLEAN_TRUE_VALUES = new Set(["true", "yes", "checked", "1"]);
const BOOLEAN_FALSE_VALUES = new Set(["false", "no", "unchecked", "0"]);

let extractionSession = null;
let contentScriptInstalled = false;

function normalizeText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function escapeAttributeSelectorValue(value) {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function createRuntimeId(prefix) {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }

  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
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
    const selectedOption = element.selectedOptions?.[0];
    return normalizeText(selectedOption?.textContent || element.value);
  }

  if (element instanceof HTMLElement && element.isContentEditable) {
    return normalizeText(element.innerText);
  }

  return "";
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

  const label = guessFieldName(element, "");
  const signature = getElementSignature(element);

  return `source:${signature}:${label}`;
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
    label: parts.at(-1) ?? ""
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
    const siblingCandidates = Array.from(current.children).filter((child) => child !== branch);

    for (const sibling of siblingCandidates) {
      if (hasInteractiveDescendant(sibling)) {
        continue;
      }

      const text = normalizeText(sibling.innerText || sibling.textContent || "");

      if (text && text.length <= 40) {
        return text.replace(/[:：*＊]\s*$/, "").trim();
      }
    }

    branch = current;
    current = current.parentElement;
    depth += 1;
  }

  return "";
}

export function resolveExtractionTarget(element) {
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

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return;
  }

  if (isHiddenElement(node)) {
    return;
  }

  for (const child of node.childNodes) {
    collectVisibleText(child, chunks);
  }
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

  const controlledIds = [
    ...String(element.getAttribute("aria-controls") ?? "")
      .split(/\s+/)
      .filter(Boolean),
    ...String(element.getAttribute("aria-owns") ?? "")
      .split(/\s+/)
      .filter(Boolean)
  ];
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

  element.focus?.();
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
  const expected = fieldRecord?.hints ?? {};
  let score = 0;

  if (isElementVisible(element)) {
    score += 100;
  }

  if (fieldRecord?.controlType && getControlType(element) === fieldRecord.controlType) {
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

  return [...candidates].sort(
    (left, right) => scoreCandidateAgainstHints(right, fieldRecord) - scoreCandidateAgainstHints(left, fieldRecord)
  )[0];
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

    const expected = fieldRecord.hints ?? {};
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

export function deriveVisibleText(element) {
  const controlValue = getControlValue(element);

  if (controlValue) {
    return controlValue;
  }

  const chunks = [];

  collectVisibleText(element, chunks);

  return normalizeText(chunks.join(" "));
}

export function buildSourceFieldKey(element) {
  if (!(element instanceof Element)) {
    return "source:unknown";
  }

  const label = guessFieldName(element, "");
  const selector = buildFieldSelector(element);

  if (selector) {
    return `source:selector:${selector}:${label}`;
  }

  return buildLegacySourceFieldKey(element);
}

export function buildTargetFieldKey(element) {
  if (!(element instanceof Element)) {
    return "target:unknown";
  }

  const selector = buildFieldSelector(element);
  const label = guessFieldName(element, "");

  return `target:${selector}:${label}`;
}

export function guessFieldName(element, value) {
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

function getSourceRuleCandidates(sourceRule, root = document) {
  const parsed = parseSourceFieldKey(sourceRule?.sourceFieldKey);

  if (!parsed) {
    return [];
  }

  switch (parsed.signatureType) {
    case "id": {
      const match = root.getElementById?.(parsed.signatureValue);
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

function getFallbackSourceCandidates(root = document) {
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
  const preferredName = normalizeText(sourceRule?.sourceFieldName);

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
  const expectedName = normalizeText(sourceRule?.sourceFieldName);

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

export function extractSourceFieldsFromTemplate(sourceRules, root = document) {
  const rules = Array.isArray(sourceRules) ? sourceRules : [];

  return rules
    .map((sourceRule) => {
      const candidates = [...getSourceRuleCandidates(sourceRule, root), ...getFallbackSourceCandidates(root)];
      const seenElements = new Set();
      const matches = [];

      for (const [index, candidate] of candidates.entries()) {
        const resolvedCandidate = resolveExtractionTarget(candidate) ?? candidate;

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
          sourceRule?.sourceFieldKey &&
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

      const bestMatch = [...matches].sort((left, right) => {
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
    hints,
    sourceUrl: window.location.href,
    sourceTitle: document.title,
    capturedAt: new Date().toISOString()
  };
}

function handleExtractionClick(event) {
  if (!extractionSession?.active) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  const target = resolveExtractionTarget(event.target instanceof Element ? event.target : null);
  const captureType = extractionSession.captureType ?? "source";

  if (captureType === "target") {
    if (!isSupportedControl(target)) {
      return;
    }

    const field = createTargetField(target);
    extractionSession.onFieldCaptured?.(field);
    globalThis.chrome?.runtime?.sendMessage?.({
      type: "page-field-mapper/target-field-captured",
      payload: field
    });
    return;
  }

  const value = deriveVisibleText(target);

  if (!value) {
    return;
  }

  const field = createSourceField(target, value);

  extractionSession.onFieldCaptured?.(field);
  globalThis.chrome?.runtime?.sendMessage?.({ type: "page-field-mapper/source-field-captured", payload: field });
}

function handleExtractionKeydown(event) {
  if (!extractionSession?.active) {
    return;
  }

  if (event.key === "Escape") {
    endExtractionSession();
  }
}

function beginCaptureSession(captureType, { onFieldCaptured } = {}) {
  if (extractionSession?.active) {
    if (extractionSession.captureType === captureType) {
      extractionSession.onFieldCaptured = onFieldCaptured;
      return extractionSession;
    }

    endExtractionSession();
  }

  extractionSession = {
    active: true,
    captureType,
    onFieldCaptured
  };

  document.addEventListener("click", handleExtractionClick, true);
  document.addEventListener("keydown", handleExtractionKeydown, true);

  return extractionSession;
}

export function beginExtractionSession({ onFieldCaptured } = {}) {
  return beginCaptureSession("source", { onFieldCaptured });
}

export function beginTargetExtractionSession({ onFieldCaptured } = {}) {
  return beginCaptureSession("target", { onFieldCaptured });
}

export function endExtractionSession() {
  if (!extractionSession?.active) {
    return;
  }

  document.removeEventListener("click", handleExtractionClick, true);
  document.removeEventListener("keydown", handleExtractionKeydown, true);
  extractionSession = null;
}

export function scanTargetFields(root = document) {
  return Array.from(root.querySelectorAll("input, textarea, select"))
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

export function fillFieldValue(element, fieldRecord, rawValue) {
  if (!(element instanceof Element)) {
    return { status: "not-found" };
  }

  const controlType = fieldRecord?.controlType || getControlType(element);
  const value = normalizeText(rawValue);

  if (TEXT_LIKE_TYPES.has(controlType)) {
    setFormControlProperty(element, "value", value);
    dispatchInputEvents(element);
    return { status: "success" };
  }

  if (controlType === "select") {
    const options = Array.from(element.options);
    const match =
      options.find((option) => normalizeText(option.textContent).toLowerCase() === value.toLowerCase()) ??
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
      const candidateLabel = candidate.closest("label")?.textContent ?? "";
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

export function applyMappings(mappings, sourceFields) {
  return mappings.map((mapping) => {
    const sourceField = sourceFields.find((field) => field.id === mapping.sourceFieldId);

    if (!sourceField) {
      return {
        targetFieldId: mapping.targetFieldId,
        status: "missing-source"
      };
    }

    const fieldRecord = mapping.targetField ?? {
      controlType: mapping.controlType,
      hints: mapping.hints ?? {},
      selector: mapping.selector || mapping.targetSelector
    };
    const selectorMatches = findAllBySelector(mapping.selector || mapping.targetSelector).filter((element) =>
      isSupportedControl(element)
    );
    const targetElement =
      chooseBestTargetCandidate(selectorMatches, fieldRecord) ||
      findBySelector(mapping.selector || mapping.targetSelector) ||
      findTargetByHints(fieldRecord);

    const result = fillFieldValue(targetElement, fieldRecord, sourceField.value);

    return {
      targetFieldId: mapping.targetFieldId,
      sourceFieldId: mapping.sourceFieldId,
      ...result
    };
  });
}

export function installContentScript() {
  if (contentScriptInstalled || !globalThis.chrome?.runtime?.onMessage) {
    return;
  }

  globalThis.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "page-field-mapper/start-extraction") {
      beginExtractionSession();
      sendResponse?.({ ok: true });
      return false;
    }

    if (message?.type === "page-field-mapper/start-target-extraction") {
      beginTargetExtractionSession();
      sendResponse?.({ ok: true });
      return false;
    }

    if (message?.type === "page-field-mapper/stop-extraction") {
      endExtractionSession();
      sendResponse?.({ ok: true });
      return false;
    }

    if (message?.type === "page-field-mapper/scan-target-fields") {
      sendResponse?.({ ok: true, payload: scanTargetFields() });
      return false;
    }

    if (message?.type === "page-field-mapper/extract-source-fields-from-template") {
      sendResponse?.({
        ok: true,
        payload: extractSourceFieldsFromTemplate(message.payload?.sourceRules ?? [])
      });
      return false;
    }

    if (message?.type === "page-field-mapper/apply-mappings") {
      sendResponse?.({
        ok: true,
        payload: applyMappings(message.payload?.mappings ?? [], message.payload?.sourceFields ?? [])
      });
      return false;
    }

    return false;
  });

  contentScriptInstalled = true;
}
