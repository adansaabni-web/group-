# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project
**FridgeWise — "What should I cook today?"**: a student group project. It's a small web app for managing fridge contents, tracking expiry dates and suggesting recipes from what's on hand, giving priority to items that expire soon. The MVP scope comes from the group's spec (written in Hebrew). The app UI is in **English and Hebrew** (see "Languages").

## Tech constraints
- **Plain HTML/CSS/JavaScript only.** There's no build step, framework, npm or bundler: Node and Python aren't installed on the dev machine. Don't add dependencies or tooling.
- The app has to run by double-clicking `index.html` (`file://`), so:
  - use classic `<script>` tags, **not** ES modules (`type="module"` fails on `file://`)
  - make no `fetch()` calls for local files
- The only network resource is the **Nunito** font from Google Fonts (`<link>` in `index.html`). The app must look fine offline using the system-font fallback, so don't add other CDNs or remote assets.
- Use ES5-style code (`var`, `function`) to match the existing files.
- Data is stored in `localStorage` under the key `fridgewise.v1` (spec §11: local storage in v1). Wrap every storage access in try/catch. With an account, `localStorage` is the working copy and `js/account.js` syncs it: call `FW.account.changed()` after saving, and give every list entry a stable `id`, because changes from two devices are merged by `id`. A new saved key must be added to `local()`, `show()` and `merge()` there.

## Structure
| File | Role |
|---|---|
| `index.html` | App shell: Fridge screen (hero card, stats, list), Cook screen, floating tab bar with a centre Add button, add/edit bottom sheet (`<dialog class="sheet">`), toast |
| `styles.css` | Mobile-first "fresh & friendly" styles. Colours are CSS variables on `:root`, with dark mode via `prefers-color-scheme` |
| `js/data.js` | Static data: `FW.CATEGORIES`, `FW.PRODUCTS` (autocomplete + default shelf life), emoji maps (`FW.CATEGORY_EMOJI`, `FW.PRODUCT_EMOJI`, `FW.RECIPE_EMOJI`), `FW.ALIASES`, `FW.STAPLES`, `FW.RECIPES` |
| `js/lang-en.js`, `js/lang-he.js` | All UI texts, one file per language (`FW.LANGS`). The Hebrew file also translates categories, products, ingredients, recipes and the Daily Boost |
| `js/i18n.js` | `FW.i18n`: picks the language, fills in `data-i18n` in the HTML, `t()` / `html()` for texts in code |
| `js/voice-en.js`, `js/voice-he.js` | Understanding spoken sentences in each language, for the browser mode of `js/voice.js` |
| `js/storage.js` | `FW.storage.load()` / `save()` |
| `js/logic.js` | Functions with no DOM access: `daysLeft`, `status`, `daysLabel`, `normalize`, `scoreRecipes`, `findProduct` |
| `js/app.js` | Rendering and event wiring (one IIFE, delegated click handler using `data-*` attributes) |
| `js/shopping.js` | Shopping list screen. Saved separately under `fridgewise.shopping.v1`; uses `FW.app.ui` |
| `js/chat.js` | Written AI assistant ("Ask the AI assistant"). Uses `POST /api/chat` when the server has an OpenAI key, otherwise `FW.voice.runText()` |
| `js/account.js` | Sign-in screen and syncing with `backend/`. Does nothing on `file://` or when `/health` has no `accounts: true` |
| `backend/` | Node server on Railway (the one part with a dependency, `pg`): `/api` accounts and data, `/health`, `/token` |
| `backend/demo/` | 50 synthetic users in a **local** database, and a local site to show them (see `backend/README.md`). Every script there must go through `guard.mjs`; never add a way around it. When the saved data gets a new field, add it to `data.mjs` |
| `js/a11y.js` | Settings sheet: accessibility options (larger text, high contrast, stop animations, underline links), also loaded by `accessibility.html` |

Script load order matters: `data.js` → `lang-en.js` → `lang-he.js` → `i18n.js` → `storage.js` → `logic.js` → `voice-en.js` → `voice-he.js` → `voice.js` → `a11y.js` → `app.js` → `shopping.js` → `chat.js` → `account.js`. Everything hangs off the global `window.FW`.

## Languages
- **No text in code.** Every text the user sees is a key in `js/lang-en.js` **and** `js/lang-he.js`. In HTML use `data-i18n="key"` (whole text of the element) or `data-i18n-attr="aria-label:key; placeholder:key"`, and keep the English text in `index.html` the same as in `lang-en.js`. In code use `FW.i18n.t(key, params)` for `textContent` and toasts, and `FW.i18n.html(key, params)` for `innerHTML` (it escapes the params). A text with a number is `{ one, two, other }`, chosen by `n`.
- **Never translate saved data.** Products keep the name they were saved with. Categories, units, places, diets and recipe ids are saved as English ids and translated only when shown (`FW.i18n.category()`, `product()`, `ingredient()`, `recipe()`, `boost()`).
- **Matching works across languages:** `FW.i18n.toEnglish()` turns a Hebrew name into the English one, so "חלב" and "Milk" match the same recipes. Other Hebrew spellings go in `aliases` in `lang-he.js`.
- **Language buttons:** any `<div data-lang-options>` gets them (sign-in screen, settings). `data-lang-options="short"` shows EN / עב, as in the voice assistant. They switch the whole app, including speech recognition.
- The choice is saved on the device under `fridgewise.lang`, not in the account. The default is English. Code that draws texts registers with `FW.i18n.onChange()` to redraw.
- **Direction:** `<html dir>` is set by `i18n.js`. In CSS use `margin-inline-start`, `inset-inline-end`, `text-align: start` and so on, never left/right. Wrap product names in `<bdi>`.
- **Hebrew wording:** gender-neutral: infinitives, nouns or plural, never masculine or feminine singular.
- **Adding a language:** copy `js/lang-he.js` (and `js/voice-he.js`; without it the voice assistant understands English), change the texts and the settings at the top, and add the `<script>` tags to `index.html` and `accessibility.html`. The language buttons appear by themselves.

## Key rules (from the spec)
- **Expiry colours (§6.3):** green when more than 3 days are left, orange at 1–3 days, red when it expires today or has already expired. The threshold is `SOON_DAYS` in `logic.js`.
- **Storage place:** a product's `place` is `"fridge"` or `"freezer"` (`FW.PLACES`). Older saved products have none, so always read it with `FW.logic.placeOf(item)`: "Frozen" category means freezer, anything else fridge. It doesn't affect expiry dates or recipe scores.
- **Monthly summary:** removing a product asks what happened to it. "Used it" and "Thrown away" add `{ id, name, date, how, left }` to `state.removed` (`how` is `"used"` or `"wasted"`, `left` is days to expiry, missing in older entries; kept for a year) and Undo takes it out again. `FW.logic.monthStats()` counts a month; `renderStats()` shows it in the "Monthly statistics" sheet: products not used well first, then used best, and the last 6 months. It counts products, not money: there are no prices in the app. "Remove, don't count" and −1 (while some is left) add nothing.
- **Diet preferences:** `state.diet` holds ids from `FW.DIETS` (`"vegan"`, `"gluten-free"`), saved with the fridge. A recipe fits only if it has the tag **and** no required ingredient is in the diet's `avoid` list (`FW.logic.dietFit()`). Optional ingredients that break it are left out of the card and named ("without pita"). People may rely on this for their health, so when in doubt don't tag.
- **Never suggest expired food:** items with `daysLeft < 0` are not counted as available. Items expiring today still count.
- **Recipe score** = % of required ingredients you have, plus 5 for each optional ingredient you have, plus an urgency bonus (+40 for an item expiring today, +30 for one expiring in 1–3 days).
- Pantry basics (`FW.STAPLES`) are assumed to be at home and are never shown as missing.
- Ingredient names are matched after `normalize()` using `FW.ALIASES`. Generic "cheese" can be satisfied by several kinds of cheese (`GENERIC` in `logic.js`).
- **Written AI assistant:** `js/chat.js` runs the tools in the browser; `backend/chat.mjs` holds the instructions, the tool list and the limits. A tool added to `js/voice.js` must be added to both lists. Conversations are kept in memory only and cleared when the sign-in screen appears. Each message gets one Undo.
- **Servings:** every recipe has `servings` and its amounts are for that many people. − / + on the card choose 1–20, and `FW.logic.amountText()` shows original amount × chosen / original servings: fractions (½, 1⅔) for pieces and spoons, rounded numbers for g and ml. An ingredient without `q` is "to taste" and never changes. The choice is kept in memory only: never write it to the recipe or to `state`. The shopping list holds names without amounts, so servings don't affect it.
- **Favorite recipes:** "Save" on a recipe card adds `{ id }` to `state.favorites` (merged by `id` between devices, doesn't change `lastUpdated`). The Favorites filter shows all of them, also when nothing in the fridge fits, but still follows the diet preferences and says how many are hidden.
- **Daily Boost:** kind, motivating words on the Cook screen, a new one every day (it replaced the lucky spin). They are not tasks: nothing to complete, count or save. `FW.logic.boosts()` mixes `FW.BOOSTS` with `FW.FOOD_BOOSTS` (about a product that expires soon). Never comment on weight, body or how much someone eats. The Hebrew words are `boosts` and `foodBoosts` in `js/lang-he.js`, in the same order. "I cooked this!" on a recipe card is separate: it is logged in `state.cooking.log` (once per recipe per day) for the monthly statistics. Old accounts still have spin fields in `state.cooking`; leave them.
- **Retention ideas (§7.3):** autocomplete with default expiry dates, a recipe hint after 2–3 items, one-tap −1, ✓ that asks before removing (`askDelete()`, also used by Delete in the edit sheet), Undo for both removals, and a gentle reminder after 3 days without updates. Keep these when changing the UI.

## Design system ("fresh & friendly")
- **Palette:** clean white & blue — soft off-white background (`--bg` #F8FAFC), white cards with a thin outline (part of the shadow variables), blue brand (`--brand` #0284C7). White on `--brand` is only 4.1:1, so use it for borders and for buttons with bold text of 19px or more; for small text, and fills behind small text, use `--brand-text`. Status colours (teal, amber, red) are `--green`, `--orange`, `--red`, each with a `-soft` tint. Always use the variables, never raw colours, so dark mode keeps working.
- **Shape:** rounded corners (`--radius` 20px, `--radius-sm` 14px), soft shadows (`--shadow`, `--shadow-sm`), Nunito at weights 600–800.
- **Icons:** emoji only. Use `emojiFor(name, category)` in `app.js`, which falls back from product to category to 🛒. Give every new product or recipe an emoji in the maps in `data.js`.
- **Patterns:**
  - Home screen hero card: deep blue-to-navy gradient (`hero--alert`) when items expire within 3 days, a lighter blue one otherwise. Its button opens the Cook screen.
  - Product rows: emoji tile with a status dot, a badge, and −1 / ✓ actions.
  - Add/edit form: a bottom sheet with tap-to-fill tiles, a quantity stepper and quick expiry chips.
  - Recipe cards: emoji, match ring (`.ring` with `--p`), servings stepper, have/need chip lists with amounts, and collapsible steps.
- Respect `prefers-reduced-motion` and keep tap targets at least 40px.
- **Accessibility:** see the section below.
- **CSS name clash to avoid:** `.urgent` is the note inside recipe cards. Don't reuse generic class names like that across components.

## Accessibility (Israeli Standard IS 5568 = WCAG 2.0 AA, required by law)
- **Contrast:** every text colour must reach at least **4.5:1** against its background (3:1 for large text), in both light and dark mode. The light-mode `--green`, `--orange`, `--red`, `--accent` and `--muted` were darkened for this, and `--on-red` is the text colour on a red fill. Check the ratio before changing any colour token: for example, `--accent` must also pass on `--accent-soft` (chef card).
- **Never use colour alone:** expiry status always has a text badge too.
- **Keyboard:** everything must be reachable and usable with Tab, Enter, Space and Esc. Use `<button>` for actions, not clickable `div`s, and never remove the `:focus-visible` outline. Rebuild lists through `keepFocus()` so focus isn't lost, and open sheets that can show messages with `openSheet()`, which moves the toast inside them.
- **Screen readers:**
  - every control needs an accessible name (visible text or `aria-label`)
  - decorative emoji get `aria-hidden="true"`
  - dynamic messages go in `role="status"` / `aria-live` regions
- **Navigation:** the bottom bar is a `<nav>` of plain buttons with `aria-current="page"`, not ARIA tabs. `showScreen(name, { focus: true })` moves focus to the `#screen-heading` `<h1>` and updates `document.title`. Pass `focus: true` only for user-initiated navigation. The skip link targets `#main`.
- **Timing:** don't auto-hide anything the user may need to act on while it has hover or focus. Toasts with Undo stay for 10 seconds and pause on hover or focus (see `toast()`).
- **Zoom:** the layout must work at 200% zoom on a phone (about 187px wide) with no horizontal scrolling or clipped text. See the "200% zoom" block at the end of `styles.css`.
- **Motion:** honour `prefers-reduced-motion`.
- **Settings panel:** the ♿ button opens the settings sheet from `js/a11y.js`. It sets the `a11y-big`, `a11y-contrast`, `a11y-still` and `a11y-links` classes on `<html>`, saved under `fridgewise.a11y`. Give any new colour token a value in the `html.a11y-contrast` block.
- **Statement:** `accessibility.html` is the accessibility statement (הצהרת נגישות), in English and Hebrew. When you add a feature that isn't fully accessible, list it under "Known limitations" in both languages with an alternative, and update the "Last updated" date. Keep it linked from the app (`.a11y-link` at the end of `<main>`).

## Common tasks
- **Add a recipe:** append to `FW.RECIPES` in `js/data.js` with `{ id, name, minutes, servings, tags, ingredients: [{ n, q, u, opt? }], steps }`. `q` is the amount for all the servings and `u` is `units`, `g`, `ml`, `tbsp`, `tsp`, `cloves`, `slices` or `cans`; only pantry basics may have no amount. Keep amounts out of the steps, because they don't change with the servings. Ingredient names must be lowercase canonical names. If a product's name differs from the ingredient name, add an alias to `FW.ALIASES`. Add the Hebrew name and steps to `recipes`, and any new ingredient to `ingredients`, in `js/lang-he.js`. Give it its diet tags, and add any new ingredient that isn't vegan or gluten-free to `avoid` in `FW.DIETS`.
- **Add a product:** append to `FW.PRODUCTS` with `{ name, category, shelf, unit }`. `category` must be one of the entries in `FW.CATEGORIES`. Add its emoji to `FW.PRODUCT_EMOJI`, keyed by the lowercase name, and its Hebrew name to `products` in `js/lang-he.js`.
- When adding a recipe, also add its emoji to `FW.RECIPE_EMOJI`, keyed by the recipe `id`.
- Escape any user-entered text with `esc()` before inserting it into HTML.

## Testing
There's no test framework. To test manually, open `index.html`, click **Try a sample fridge** (the "Daniel" scenario from the spec) and press **What should I cook today?** on the hero card. Expected result:
- The cottage cheese pan pie ranks first.
- The pasta recipe lists pasta and garlic as missing.

Also check at phone width (375px) and in dark mode, in both languages, use the app with the keyboard only, and check contrast for any colour you changed.

## Out of scope for the MVP (spec §9–10)
AI agent, barcode scanning, push notifications, automatic shopping list, shared fridge, calories. Don't add these unless asked.

## Git
- Remote: `https://github.com/adansaabni-web/group-` (public), branch `main`.
- `.gitignore` excludes `.claude/`, `FridgeWise.zip`, `.env*` and key files. Never commit secrets or personal data.
