#!/usr/bin/env node
// Extracts the visible copy of a rendered page, in reading order, plus a
// full-page screenshot, so it can be compared string by string with Figma.
//
// Usage:
//   node extract_page_text.cjs <url-or-html-file> <out-dir> [--width 1440] [--wait 2000] [--storage state.json]
//
// Writes:
//   <out-dir>/page-text.json  [{ text, tag, role, kind, path }]
//   <out-dir>/page.png        full-page screenshot

// CommonJS so a globally installed playwright resolves through NODE_PATH.
const { chromium } = require('playwright');
const { mkdirSync, writeFileSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { pathToFileURL } = require('node:url');

const [, , target, outDir, ...rest] = process.argv;
if (!target || !outDir) {
  console.error('Usage: node extract_page_text.cjs <url-or-html-file> <out-dir> [--width 1440] [--wait 2000] [--storage state.json]');
  process.exit(1);
}

const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const width = Number(opt('width', 1440));
const wait = Number(opt('wait', 2000));
const storage = opt('storage');

const url = /^https?:\/\//.test(target) ? target : pathToFileURL(resolve(target)).href;
mkdirSync(outDir, { recursive: true });

(async () => {

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width, height: 900 },
  ...(storage ? { storageState: storage } : {}),
});
const page = await context.newPage();
await page.goto(url, { waitUntil: 'networkidle' }).catch(() => page.goto(url));
await page.waitForTimeout(wait);

const items = await page.evaluate(() => {
  const out = [];
  const isVisible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const pathOf = (el) => {
    const parts = [];
    for (let n = el; n && n !== document.body && parts.length < 4; n = n.parentElement) {
      parts.unshift(n.tagName.toLowerCase() + (n.id ? `#${n.id}` : ''));
    }
    return parts.join(' > ');
  };

  // Group text by its closest non-inline ancestor, so a sentence with
  // <b>, <a> or <span> inside it stays one string.
  const blockOf = (el) => {
    while (el.parentElement && el !== document.body && getComputedStyle(el).display === 'inline') el = el.parentElement;
    return el;
  };

  // Visible text nodes, in DOM order.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const p = n.parentElement;
      if (!p || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(p.tagName)) return NodeFilter.FILTER_REJECT;
      if (!n.textContent.trim()) return NodeFilter.FILTER_REJECT;
      return isVisible(p) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const seen = new Map();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = blockOf(n.parentElement);
    if (!seen.has(el)) {
      const entry = { text: '', tag: el.tagName.toLowerCase(), role: el.getAttribute('role'), kind: 'text', path: pathOf(el) };
      seen.set(el, entry);
      out.push(entry);
    }
    seen.get(el).text += n.textContent;
  }
  for (const e of out) e.text = e.text.replace(/\s+/g, ' ').trim();

  // Copy that is not a text node: placeholders, alt text, aria labels, tooltips.
  for (const el of document.querySelectorAll('[placeholder], img[alt], [aria-label], [title]')) {
    if (!isVisible(el)) continue;
    for (const [attr, kind] of [['placeholder', 'placeholder'], ['alt', 'alt'], ['aria-label', 'aria-label'], ['title', 'tooltip']]) {
      const v = el.getAttribute(attr);
      if (v && v.trim()) out.push({ text: v.trim(), tag: el.tagName.toLowerCase(), role: el.getAttribute('role'), kind, path: pathOf(el) });
    }
  }
  return out.filter((e) => e.text);
});

writeFileSync(join(outDir, 'page-text.json'), JSON.stringify(items, null, 2));
await page.screenshot({ path: join(outDir, 'page.png'), fullPage: true });
await browser.close();
console.log(`Extracted ${items.length} strings from ${url} -> ${outDir}`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
