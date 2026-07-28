/**
 * Snapshot engine — extracts a DOM-based accessibility snapshot from a Playwright page.
 * Uses the browser's own Accessibility DOM API to build a tree with stable element refs.
 *
 * This is more robust than Playwright's accessibility.snapshot() which can return null
 * on pages without explicit ARIA roles.
 */

/**
 * Take a snapshot of the page's interactive elements.
 * Returns a structured object with elements + ref IDs (e1, e2, ...).
 *
 * @param {import('playwright').Page} page
 * @param {object} opts - { maxElements, query }
 * @returns {object} { elements, url, title, treeText }
 */
export async function snapshotPage(page, opts = {}) {
  const maxElements = opts.maxElements || 200;

  const [url, title] = await Promise.all([
    page.url(),
    page.title(),
  ]);

  // Use DOM evaluation to extract interactive elements with their roles/names
  const rawElements = await page.evaluate((max) => {
    const results = [];
    const actionableSelectors = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'textarea',
      'select',
      '[role="button"]',
      '[role="link"]',
      '[role="textbox"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="combobox"]',
      '[role="listbox"]',
      '[role="menuitem"]',
      '[role="menuitemcheckbox"]',
      '[role="menuitemradio"]',
      '[role="tab"]',
      '[role="option"]',
      '[role="switch"]',
      '[role="slider"]',
      '[contenteditable="true"]',
      '[tabindex]',
    ];

    // Also include headings and visible text nodes for context
    const contextSelectors = [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'label',
      'th',
      'td',
      'legend',
    ];

    function getRole(el) {
      const explicitRole = el.getAttribute('role');
      if (explicitRole) return explicitRole;

      const tag = el.tagName.toLowerCase();
      const type = el.getAttribute('type')?.toLowerCase();

      const roleMap = {
        a: 'link',
        button: 'button',
        input: type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' :
               type === 'submit' || type === 'button' || type === 'reset' ? 'button' :
               type === 'search' || el.getAttribute('type') === 'search' ? 'searchbox' :
               type === 'number' || type === 'range' ? 'spinbutton' :
               type === 'password' ? 'textbox' :
               tag === 'textarea' ? 'textbox' :
               el.tagName === 'SELECT' ? 'combobox' : 'textbox',
        textarea: 'textbox',
        select: 'combobox',
        h1: 'heading', h2: 'heading', h3: 'heading',
        h4: 'heading', h5: 'heading', h6: 'heading',
        img: 'image',
        label: 'label',
        th: 'columnheader',
        td: 'cell',
      };
      return roleMap[tag] || 'generic';
    }

    function getName(el) {
      // Try aria-label first
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel) return ariaLabel.trim();

      // Try aria-labelledby
      const labelledby = el.getAttribute('aria-labelledby');
      if (labelledby) {
        const labelEl = document.getElementById(labelledby);
        if (labelEl) return labelEl.textContent.trim();
      }

      // Try associated <label>
      if (el.id) {
        const label = document.querySelector(`label[for="${el.id}"]`);
        if (label) return label.textContent.trim();
      }

      // Try title attribute
      const title = el.getAttribute('title');
      if (title) return title.trim();

      // Try alt for images
      if (el.tagName === 'IMG') {
        const alt = el.getAttribute('alt');
        if (alt) return alt.trim();
      }

      // Try placeholder
      const placeholder = el.getAttribute('placeholder');
      if (placeholder) return placeholder.trim();

      // Try text content (trimmed, limited)
      const text = el.textContent?.trim();
      if (text && text.length < 200) return text;

      // Try value for inputs
      if (el.value) return el.value;

      return '';
    }

    function isActionable(el) {
      const role = getRole(el);
      const actionableRoles = [
        'button', 'link', 'textbox', 'searchbox', 'spinbutton', 'checkbox',
        'radio', 'combobox', 'listbox', 'menuitem', 'menuitemcheckbox',
        'menuitemradio', 'tab', 'option', 'switch', 'slider',
      ];
      return actionableRoles.includes(role);
    }

    function getDepth(el) {
      let depth = 0;
      let parent = el.parentElement;
      while (parent) {
        depth++;
        parent = parent.parentElement;
      }
      return Math.min(depth, 25);
    }

    // Collect all actionable elements
    const actionElements = new Set();
    for (const selector of actionableSelectors) {
      document.querySelectorAll(selector).forEach(el => {
        // Skip hidden elements
        if (el.offsetParent === null && el.tagName !== 'INPUT') return;
        if (window.getComputedStyle(el).display === 'none') return;
        if (window.getComputedStyle(el).visibility === 'hidden') return;
        actionElements.add(el);
      });
    }

    // Also collect context elements (headings, labels)
    const contextElements = new Set();
    for (const selector of contextSelectors) {
      document.querySelectorAll(selector).forEach(el => {
        if (el.offsetParent === null) return;
        if (window.getComputedStyle(el).display === 'none') return;
        contextElements.add(el);
      });
    }

    // Merge and sort by document order
    const all = new Set([...actionElements, ...contextElements]);
    let sorted = Array.from(all).sort((a, b) => {
      if (a === b) return 0;
      let pos = a.compareDocumentPosition(b);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    // Limit elements
    sorted = sorted.slice(0, max);

    // Build a CSS path for each element (for reliable resolution later)
    function buildSelector(el) {
      if (el.id) return `#${CSS.escape(el.id)}`;

      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role');
      const name = getName(el);

      // For inputs, try to build a specific selector
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        const type = el.getAttribute('type');
        const name = el.getAttribute('name');
        const placeholder = el.getAttribute('placeholder');

        if (name) return `${tag}[name="${name}"]`;
        if (placeholder) return `${tag}[placeholder="${CSS.escape(placeholder)}"]`;
        if (type) return `${tag}[type="${type}"]`;
      }

      // Use nth-of-type as fallback
      const parent = el.parentElement;
      if (!parent) return tag;

      const siblings = Array.from(parent.children).filter(c => c.tagName === el.tagName);
      if (siblings.length === 1) return `${buildSelector(parent)} > ${tag}`;
      const index = siblings.indexOf(el) + 1;
      return `${buildSelector(parent)} > ${tag}:nth-of-type(${index})`;
    }

    for (const el of sorted) {
      results.push({
        role: getRole(el),
        name: getName(el),
        value: el.value || '',
        depth: getDepth(el),
        actionable: isActionable(el),
        selector: buildSelector(el),
        tag: el.tagName.toLowerCase(),
        href: el.getAttribute('href') || undefined,
        type: el.getAttribute('type') || undefined,
        checked: el.checked || undefined,
        placeholder: el.getAttribute('placeholder') || undefined,
      });
    }

    return results;
  }, maxElements);

  // Build element refs
  const elements = rawElements.map((el, i) => ({
    ref: `e${i + 1}`,
    role: el.role,
    name: el.name,
    value: el.value,
    depth: el.depth,
    actionable: el.actionable,
    selector: el.selector,
    tag: el.tag,
    href: el.href,
    type: el.type,
    checked: el.checked,
    placeholder: el.placeholder,
  }));

  // Build tree text
  const treeText = elements.map(el => {
    const indent = '  '.repeat(el.depth);
    const flag = el.actionable ? '*' : ' ';
    const flags = [];
    if (el.actionable) flags.push('*');
    if (el.checked) flags.push('[x]');
    const flagStr = flags.length ? ' ' + flags.join('') : '';
    const valueStr = el.value ? ` = "${truncate(el.value, 50)}"` : '';
    const hrefStr = el.href ? ` -> ${truncate(el.href, 60)}` : '';
    return `${indent}[${el.ref}]${flagStr} ${el.role}: "${truncate(el.name, 80)}"${valueStr}${hrefStr}`;
  }).join('\n');

  return {
    url,
    title,
    elementCount: elements.length,
    elements,
    treeText,
  };
}

/**
 * Resolve an element ref to a Playwright locator using the CSS selector from snapshot.
 */
export async function resolveRef(page, ref, snapshot) {
  if (!snapshot) {
    snapshot = await snapshotPage(page);
  }
  const element = snapshot.elements.find(e => e.ref === ref);
  if (!element) throw new Error(`Element ref ${ref} not found in snapshot`);

  // Use the CSS selector built during snapshot
  if (element.selector) {
    const locator = page.locator(element.selector).first();
    const count = await locator.count();
    if (count > 0) return locator;
  }

  // Fallback: try role + name
  if (element.name && element.role) {
    const roleMap = {
      'link': 'link',
      'button': 'button',
      'textbox': 'textbox',
      'checkbox': 'checkbox',
      'radio': 'radio',
      'combobox': 'combobox',
      'tab': 'tab',
      'menuitem': 'menuitem',
    };
    const pwRole = roleMap[element.role];
    if (pwRole) {
      const locator = page.getByRole(pwRole, { name: element.name }).first();
      const count = await locator.count();
      if (count > 0) return locator;
    }

    // Try by text
    const textLocator = page.getByText(element.name, { exact: true }).first();
    const textCount = await textLocator.count();
    if (textCount > 0) return textLocator;
  }

  throw new Error(`Could not resolve element ${ref} (${element.role}: "${element.name}")`);
}

function truncate(str, max) {
  if (!str) return '';
  if (str.length <= max) return str;
  return str.slice(0, max - 3) + '...';
}