---
name: content-qa
description: Compare the copy on a live or local page with its Figma design and list every content difference (missing or extra strings, wording, capitalization, punctuation, terminology, variables, untranslated text). Use when someone asks to QA, check, review or compare a page, screen, modal or flow against Figma, to "check the copy against the design", or shares a page URL or screenshot together with a figma.com link.
---

# Content QA: page vs. Figma

Compare the text a user actually sees on a page with the text in the Figma design it was built from, then report every difference in one table. The Figma file is the source of truth for copy unless the user says otherwise. Our source language is American English.

This skill reports differences. It doesn't edit code or Figma unless the user asks for that afterward.

## 1. Collect the inputs

You need two things. Ask only for what's missing.

| Input | Accepted forms |
|---|---|
| **Page** | A public or local URL (`http://localhost:3000/...`), a screenshot, or the source files/locale keys behind the page |
| **Figma** | A `figma.com/design/...` link, ideally with `?node-id=` pointing at the frame to check |

Also confirm, only when it's unclear:
- **Locale.** If the page is in Italian (or another language) and Figma is in English, this is a translation check. Compare meaning, not exact wording, and flag untranslated strings.
- **State.** If the Figma link points at a section with several frames (empty state, error, filled), ask which one matches the page, or compare all of them and note which states the page doesn't show.

## 2. Get the Figma copy

Parse the link as the Figma MCP server instructions describe: `fileKey` comes from the path, and `node-id` `123-456` becomes `123:456`. For branch links, use the branch key.

1. Call `create_session` with the `fileKey` and a short task description. Reuse the session ID on every later Figma call.
2. Call `get_screenshot` on the node so you can see the layout and match strings by position.
3. Extract the exact text of every text layer under the node, in reading order (top to bottom, left to right). Preferred: a read-only `use_figma` script (load `/figma-use` first, as the server requires) that returns, for each `TEXT` node, its `id`, layer `name`, parent frame name and `characters`. Example body:
   ```js
   const root = await figma.getNodeByIdAsync('123:456');
   return root.findAll(n => n.type === 'TEXT' && n.visible)
     .map(n => ({ id: n.id, name: n.name, parent: n.parent?.name, text: n.characters }));
   ```
   Fallback: `get_design_context` (load `/figma-design-to-code` first) and take the string literals from the returned code. `get_metadata` alone isn't enough, because layer names often differ from the text the layer shows.
4. Keep the exact characters. Curly vs. straight quotes, ellipsis vs. three dots, and non-breaking spaces all matter.

## 3. Get the page copy

**From a URL.** Run the bundled extractor. It renders the page in the preinstalled Chromium, saves a full-page screenshot, and writes every visible string in DOM order, including placeholders, alt text, `aria-label`s and tooltips:

```bash
node .claude/skills/content-qa/scripts/extract_page_text.cjs <url> <scratchpad>/content-qa [--width 1440] [--wait 2000] [--storage state.json]
```

Then read `<scratchpad>/content-qa/page-text.json` and look at `page.png`. Match `--width` to the Figma frame width so responsive copy (short labels, hidden text) is comparable.

Most Factorial app pages need a login. If the page redirects to sign-in, don't guess credentials. Ask the user for one of these:
- a Playwright `storageState` JSON for a test account (pass it with `--storage`),
- a local or staging URL that doesn't need auth,
- a screenshot of the page.

**From a screenshot.** Open it with Read and transcribe every visible string, in reading order. Say in the report that the page copy came from a screenshot, so hidden copy (tooltips, placeholders, `aria-label`s) wasn't checked.

**From code.** Find the component and resolve its i18n keys in the locale files (for example `en.json`, `en.yml`, `it.json`). Note any string that's hardcoded instead of coming from a locale key: it can't be translated.

## 4. Compare

Pair each Figma string with its page counterpart by position, section and role (heading with heading, button with button). Don't pair only by text similarity, since that hides real changes. Then classify every difference:

| Type | What it covers |
|---|---|
| **Missing** | In Figma, not on the page |
| **Extra** | On the page, not in Figma |
| **Wording** | Different words or a different meaning |
| **Capitalization** | Sentence case vs. Title Case, brand and feature names |
| **Punctuation** | Periods, commas, colons, quotes (`"` vs. `“ ”`), ellipsis (`...` vs. `…`), dashes |
| **Spelling / spacing** | Typos, double spaces, missing spaces, British vs. American spelling |
| **Terminology** | A product term that differs from Figma or is used inconsistently on the page (for example "Time off" vs. "Absences") |
| **Variable** | Interpolation shown raw (`{{name}}`, `%{count}`, `undefined`, `null`), a wrong plural ("1 days"), or a broken date or number format |
| **Untranslated / key** | Raw i18n keys (`time_off.request.title`), or text in the wrong language for the locale |
| **Truncation / layout** | Text cut off, ellipsized or wrapped differently than in Figma (check the screenshots) |
| **Order** | Same strings, different sequence |

Severity:
- **High.** Changes meaning, missing or wrong CTA, raw key or variable, untranslated text, legal or pricing copy.
- **Medium.** Wording, terminology, missing helper or error text, truncation that hides information.
- **Low.** Capitalization, punctuation, spacing, order.

Don't report these as differences:
- Sample data in Figma (names, dates, amounts, avatars, "Lorem ipsum") vs. real data on the page. List them once under "Ignored" so the reader knows they were seen.
- Whitespace that only comes from HTML formatting.
- Copy in browser or OS chrome.

When Figma itself has a content problem (a typo, inconsistent terminology, text that doesn't follow the style guide), add it as a separate note marked **Figma issue**. Don't silently treat the page as wrong.

## 5. Report

Reply in the user's language. Keep strings exactly as they appear, in their original language. Use this structure:

```markdown
## Content QA: <page name>

**Page:** <url or "screenshot"> · **Figma:** <link to node> · **Locale:** en-US · **Width:** 1440px
**Result:** 7 differences (2 high, 3 medium, 2 low) · 31 strings match

| # | Location | Figma | Page | Type | Severity | Suggested fix |
|---|---|---|---|---|---|---|
| 1 | Header › primary button | Request time off | Request Time Off | Capitalization | Low | Use sentence case: "Request time off" |
| 2 | Empty state › body | You don’t have any requests yet. | — | Missing | Medium | Add the empty-state body copy |
| 3 | Table › counter | 1 day | 1 days | Variable | High | Fix the pluralization rule for count = 1 |

**Figma issues**
- Empty state title says "Absences" while the rest of the frame says "Time off".

**Ignored:** sample names and dates in the table rows.

**Not checked:** <states or hidden copy that couldn't be verified, and why>
```

Rules for the table:
- One row per difference, in reading order. Show `—` for an empty side.
- Show the exact strings. When the difference is a single character, call it out in the fix (for example "straight apostrophe → curly ’").
- **Location** uses the Figma frame or layer path, so the designer and developer can both find it.
- If there are no differences, say so plainly and still list what was compared and what wasn't checked.

If the user wants to keep or share the result, offer to export it as a CSV or a doc. Offer to fix the copy in code (locale files) only when the user asks.
