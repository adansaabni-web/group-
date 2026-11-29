# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project
**FridgeWise — "What should I cook today?"**: a student group project. It's a small web app for managing fridge contents, tracking expiry dates and suggesting recipes from what's on hand, giving priority to items that expire soon. The MVP scope comes from the group's spec (written in Hebrew). The app UI is in **English**.

## Tech constraints
- **Plain HTML/CSS/JavaScript only.** There's no build step, framework, npm or bundler: Node and Python aren't installed on the dev machine. Don't add dependencies or tooling.
- The app has to run by double-clicking `index.html` (`file://`), so:
  - use classic `<script>` tags, **not** ES modules (`type="module"` fails on `file://`)
  - make no `fetch()` calls for local files
- The only network resource is the **Nunito** font from Google Fonts (`<link>` in `index.html`). The app must look fine offline using the system-font fallback, so don't add other CDNs or remote assets.
- Use ES5-style code (`var`, `function`) to match the existing files.
- Data is stored in `localStorage` under the key `fridgewise.v1` (spec §11: local storage in v1). Wrap every storage access in try/catch.

## Structure
| File | Role |
|---|---|
| `index.html` | App shell: Fridge screen (hero card, stats, list), Cook screen, floating tab bar with a centre Add button, add/edit bottom sheet (`<dialog class="sheet">`), toast |
| `styles.css` | Mobile-first "fresh & friendly" styles. Colours are CSS variables on `:root`, with dark mode via `prefers-color-scheme` |
| `js/data.js` | Static data: `FW.CATEGORIES`, `FW.PRODUCTS` (autocomplete + default shelf life), emoji maps (`FW.CATEGORY_EMOJI`, `FW.PRODUCT_EMOJI`, `FW.RECIPE_EMOJI`), `FW.ALIASES`, `FW.STAPLES`, `FW.RECIPES` |
| `js/storage.js` | `FW.storage.load()` / `save()` |
| `js/logic.js` | Pure functions with no DOM access: `daysLeft`, `status`, `daysLabel`, `normalize`, `scoreRecipes`, `findProduct` |
| `js/app.js` | Rendering and event wiring (one IIFE, delegated click handler using `data-*` attributes) |
| `js/a11y.js` | Accessibility settings sheet (larger text, high contrast, stop animations, underline links), also loaded by `accessibility.html` |

Script load order matters: `data.js` → `storage.js` → `logic.js` → `voice.js` → `a11y.js` → `app.js`. Everything hangs off the global `window.FW`.

## Key rules (from the spec)
- **Expiry colours (§6.3):** green when more than 3 days are left, orange at 1–3 days, red when it expires today or has already expired. The threshold is `SOON_DAYS` in `logic.js`.
- **Never suggest expired food:** items with `daysLeft < 0` are not counted as available. Items expiring today still count.
- **Recipe score** = % of required ingredients you have, plus 5 for each optional ingredient you have, plus an urgency bonus (+40 for an item expiring today, +30 for one expiring in 1–3 days).
- Pantry basics (`FW.STAPLES`) are assumed to be at home and are never shown as missing.
- Ingredient names are matched after `normalize()` using `FW.ALIASES`. Generic "cheese" can be satisfied by several kinds of cheese (`GENERIC` in `logic.js`).
- **Cook & win (lucky spin):** "I cooked this!" on a recipe card logs it in `state.cooking` (once per recipe per day). Every `COOKS_PER_SPIN` (3) dishes earn a spin; `FW.logic.cookStats()` derives spins left. Prizes are `FW.SPIN_PRIZES` in `data.js` (keep 8, one per 45° slice). The spin uses up the spin and saves the prize before the animation starts.
- **Retention ideas (§7.3):** autocomplete with default expiry dates, a recipe hint after 2–3 items, one-tap ✓ / −1 with Undo, and a gentle reminder after 3 days without updates. Keep these when changing the UI.

## Design system ("fresh & friendly")
- **Palette:** blue & white — white background (`--bg`) and cards, blue brand (`--brand`), lighter blue accent (`--accent`). Status colours are `--green`, `--orange`, `--red`, each with a `-soft` tint. Always use the variables, never raw colours, so dark mode keeps working.
- **Shape:** rounded corners (`--radius` 20px, `--radius-sm` 14px), soft shadows (`--shadow`, `--shadow-sm`), Nunito at weights 600–800.
- **Icons:** emoji only. Use `emojiFor(name, category)` in `app.js`, which falls back from product to category to 🛒. Give every new product or recipe an emoji in the maps in `data.js`.
- **Patterns:**
  - Home screen hero card: deep navy (`hero--alert`) when items expire within 3 days, blue otherwise. Its button opens the Cook screen.
  - Product rows: emoji tile with a status dot, a badge, and −1 / ✓ actions.
  - Add/edit form: a bottom sheet with tap-to-fill tiles, a quantity stepper and quick expiry chips.
  - Recipe cards: emoji, match ring (`.ring` with `--p`), have/need chip lists, and collapsible steps.
- Respect `prefers-reduced-motion` and keep tap targets at least 40px.
- **Accessibility (Israeli Standard IS 5568 = WCAG 2.0 AA):** text contrast ≥ 4.5:1 in light and dark mode (status text uses the darker `--green`/`--orange`/`--red`; `--on-red` is the text colour on a red fill); everything works by keyboard; icon-only buttons get an `aria-label` and emoji get `aria-hidden="true"`; never convey status by colour alone; don't auto-hide anything the user may need to act on while it has hover or focus (see `toast()`). The bottom bar is a `<nav>` with `aria-current="page"`, not tabs. Keep `accessibility.html` (the accessibility statement linked from the app) up to date when you change these. The ♿ button opens the settings sheet from `js/a11y.js`: it sets `a11y-big`, `a11y-contrast`, `a11y-still` and `a11y-links` classes on `<html>` (saved under `fridgewise.a11y`). Give any new colour token a value in the `html.a11y-contrast` block.
- **CSS name clash to avoid:** `.urgent` is the note inside recipe cards. Don't reuse generic class names like that across components.

## Common tasks
- **Add a recipe:** append to `FW.RECIPES` in `js/data.js` with `{ id, name, minutes, tags, ingredients: [{ n, opt? }], steps }`. Ingredient names must be lowercase canonical names. If a product's name differs from the ingredient name, add an alias to `FW.ALIASES`.
- **Add a product:** append to `FW.PRODUCTS` with `{ name, category, shelf, unit }`. `category` must be one of the entries in `FW.CATEGORIES`. Add its emoji to `FW.PRODUCT_EMOJI`, keyed by the lowercase name.
- When adding a recipe, also add its emoji to `FW.RECIPE_EMOJI`, keyed by the recipe `id`.
- Escape any user-entered text with `esc()` before inserting it into HTML.

## Testing
There's no test framework. To test manually, open `index.html`, click **Try a sample fridge** (the "Daniel" scenario from the spec) and press **What should I cook today?** on the hero card. Expected result:
- The cottage cheese pan pie ranks first.
- The pasta recipe lists pasta and garlic as missing.

Also check at phone width (375px) and in dark mode.

## Out of scope for the MVP (spec §9–10)
AI agent, barcode scanning, push notifications, automatic shopping list, shared fridge, cloud sync, calories. Don't add these unless asked.

## Git
- Remote: `https://github.com/adansaabni-web/group-` (public), branch `main`.
- `.gitignore` excludes `.claude/`, `FridgeWise.zip`, `.env*` and key files. Never commit secrets or personal data.
