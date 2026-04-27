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

function escapeAttributeValue(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function normalizeText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function escapeCssIdentifier(value) {
  if (globalThis.CSS?.escape) {
    return globalThis.CSS.escape(value);
  }

  return String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function isLikelyValidationText(text) {
  return /不能为空|必填|请(?:输|选|填)|格式|错误|不正确|无效|校验/.test(text);
}

function hasInteractiveDescendant(element) {
  if (!(element instanceof Element)) {
    return false;
  }

  return Boolean(element.querySelector("input, textarea, select, [contenteditable='true']"));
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
    const siblingCandidates = [
      ...children.slice(0, branchIndex).reverse(),
      ...children.slice(branchIndex + 1)
    ];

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
  const nthOfType =
    element.parentElement
      ? Array.from(element.parentElement.children).filter(
          (child) => child.tagName.toLowerCase() === tagName
        ).indexOf(element) + 1
      : 1;

  if (placeholder) {
    return `${tagName}${inputType ? `[type="${escapeAttributeValue(inputType)}"]` : ""}[placeholder="${escapeAttributeValue(placeholder)}"]`;
  }

  if (ariaLabel) {
    return `${tagName}[aria-label="${escapeAttributeValue(ariaLabel)}"]`;
  }

  return `${tagName}:nth-of-type(${nthOfType})`;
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

export function isSupportedControl(element) {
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

export function getControlType(element) {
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

  if (SUPPORTED_INPUT_TYPES.has(inputType)) {
    return inputType;
  }

  return "";
}

export function buildFieldSelector(element) {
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
        ? Array.from(current.parentElement.children).filter(
            (child) => child.tagName.toLowerCase() === tagName
          ).indexOf(current) + 1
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

export function extractFieldHints(element) {
  const label = getElementLabel(element) || getAncestorFieldLabel(element);
  const placeholder = normalizeText(element?.getAttribute?.("placeholder"));
  const name = normalizeText(element?.getAttribute?.("name"));
  const ariaLabel = normalizeText(element?.getAttribute?.("aria-label"));
  const nearbyText = getNearbyText(element);

  return {
    label,
    placeholder,
    name,
    ariaLabel,
    nearbyText
  };
}
