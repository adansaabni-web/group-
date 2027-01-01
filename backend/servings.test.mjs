// Amounts for a number of servings (js/logic.js), with the real recipes of js/data.js. No database or server needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const app = vm.createContext({
  localStorage: { getItem: () => null, setItem() {} }, navigator: { language: 'en' },
  document: { documentElement: { classList: { add() {}, remove() {} }, setAttribute() {} }, querySelectorAll: () => [], addEventListener() {} },
});
app.window = app; app.addEventListener = () => {};
for (const f of ['data', 'lang-en', 'lang-he', 'i18n', 'logic']) vm.runInContext(readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8'), app);
const { RECIPES, LANGS, STAPLES, logic: L } = app.FW;

const recipe = (q, u, servings = 2) => ({ servings, ingredients: [{ n: 'x', q, u }] });
const amount = (q, u, from, to) => L.amountText(recipe(q, u, from), 'x', to);

test('new amount = original amount * new servings / original servings', () => {
  assert.equal(L.scaleAmount(200, 2, 5), 500);
  assert.equal(L.scaleAmount(3, 4, 1), .75);
  assert.equal(amount(200, 'g', 2, 4), '400 g');
  assert.equal(amount(200, 'g', 2, 1), '100 g');
  assert.equal(amount(2, 'tbsp', 2, 2), '2 tbsp');
});

test('fractions and decimals are easy to read', () => {
  assert.equal(amount(1, 'units', 2, 1), '½');
  assert.equal(amount(1, 'units', 2, 3), '1½');
  assert.equal(amount(1, 'units', 3, 1), '⅓');
  assert.equal(amount(1, 'units', 3, 5), '1⅔');
  assert.equal(amount(.25, 'units', 1, 3), '¾');
  assert.equal(amount(1, 'units', 20, 1), '⅛');        // never 0
  assert.equal(amount(1, 'units', 20, 19), '1');
  assert.equal(amount(50, 'g', 4, 1), '13 g');
  assert.equal(amount(125, 'g', 2, 7), '440 g');
  assert.equal(amount(1, 'g', 20, 1), '1 g');
});

test('one or many', () => {
  assert.equal(amount(1, 'slices', 2, 1), '½ slice');
  assert.equal(amount(1, 'slices', 1, 1), '1 slice');
  assert.equal(amount(1, 'slices', 2, 3), '1½ slices');
  assert.equal(amount(21, 'slices', 20, 1), '1 slice');
});

test('servings stay between 1 and 20', () => {
  for (const [n, want] of [[0, 1], [-5, 1], [1, 1], [20, 20], [21, 20], [NaN, 1]]) assert.equal(L.clampServings(n), want);
});

test('every recipe has servings, and every ingredient has an amount or is "to taste"', () => {
  const before = JSON.stringify(RECIPES);
  for (const r of RECIPES) {
    assert.ok(Number.isInteger(r.servings) && r.servings >= L.MIN_SERVINGS && r.servings <= L.MAX_SERVINGS, r.id);
    for (const i of r.ingredients) {
      if (i.q === undefined) {
        assert.ok(STAPLES.includes(i.n), `${r.id}: ${i.n} has no amount`);
        for (const n of [1, 20]) assert.equal(L.amountText(r, i.n, n), 'to taste');
        continue;
      }
      assert.ok(i.q > 0, `${r.id}: ${i.n}`);
      for (const l of ['en', 'he']) assert.ok(LANGS[l].strings[`amount.${i.u}`], `${l}: ${i.u}`);
      for (let n = 1; n <= 20; n++) assert.match(L.amountText(r, i.n, n), /^[1-9⅛¼⅓⅜½⅝⅔¾⅞]/, `${r.id}: ${i.n} for ${n}`);
    }
  }
  assert.equal(JSON.stringify(RECIPES), before);       // the original recipes never change
});
