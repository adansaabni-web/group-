// Makes the synthetic users. No database here. The same date and time always give the same data, and dates are relative to today.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export const USERS = 50, DAYS = 90;

// The app's own product and recipe lists, so the demo data always matches them
const app = vm.createContext({}); app.window = app;
for (const f of ['data', 'lang-en', 'lang-he']) vm.runInContext(readFileSync(new URL(`../../js/${f}.js`, import.meta.url), 'utf8'), app);
const { PRODUCTS, RECIPES, DIETS, ALIASES, LANGS } = app.FW;
const HE = LANGS.he.products;

/* Usage patterns. every: days between shopping trips, buys: products in each trip, waste: chance that a product is
   thrown away, cooks: chance to cook a recipe on a day, from/to: first and last active day (0 = today). */
export const PERSONAS = {
  balanced: { users: 10, every: 5, buys: 6, waste: .15, cooks: .3 },
  careful: { users: 8, every: 4, buys: 5, waste: .02, cooks: .5 },
  wasteful: { users: 7, every: 6, buys: 9, waste: .5, cooks: .1 },
  family: { users: 7, every: 3, buys: 9, waste: .12, cooks: .6, big: true },
  freezer: { users: 5, every: 10, buys: 12, waste: .06, cooks: .25, freeze: .9 },
  vegan: { users: 5, every: 5, buys: 7, waste: .1, cooks: .4, diet: ['vegan'] },
  'gluten-free': { users: 3, every: 5, buys: 6, waste: .1, cooks: .35, diet: ['gluten-free'] },
  lapsed: { users: 3, every: 6, buys: 6, waste: .25, cooks: .15, to: -18 },   // stopped using the app
  new: { users: 2, every: 3, buys: 4, waste: 0, cooks: .2, from: -4 },        // joined this week
};

// The amount the app would call low, for each unit
export const LOW = { units: 1, g: 100, ml: 200 };

// Small seeded random generator (mulberry32)
function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function avoids(diets, name) {
  const key = name.toLowerCase(), plain = ALIASES[key] || key;
  return diets.some(id => DIETS.find(d => d.id === id).avoid.some(a => a === plain || a === key));
}
// Same rule as FW.logic.dietFit(): it needs the tag, and no required ingredient that breaks the diet
function fits(diets, recipe) {
  return diets.every(id => recipe.tags.includes(id)) && !recipe.ingredients.some(i => !i.opt && avoids(diets, i.n));
}

function makeUser(n, persona, now, lowStock) {
  const p = PERSONAS[persona], rnd = random(7919 * n), diets = p.diet || [], from = p.from ?? -DAYS, to = p.to ?? 0;
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const shuffle = list => list.map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);
  const date = (d, hour = 12) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, hour);
  const iso = d => { const x = date(d); return [x.getFullYear(), x.getMonth() + 1, x.getDate()].map(v => String(v).padStart(2, '0')).join('-'); };
  const hebrew = n % 2 === 0;                                 // every second user types product names in Hebrew
  const label = product => hebrew ? HE[product.name] : product.name;
  const user = `demo-${String(n).padStart(2, '0')}-${persona}`;
  const products = PRODUCTS.filter(x => !avoids(diets, x.name)), recipes = RECIPES.filter(r => fits(diets, r));
  const items = [], removed = [], log = [], busy = new Map(), active = new Set([to]);
  let count = 0;

  function amount(product) {
    const big = p.big ? 2 : 1;
    return product.unit === 'units' ? int(2, 6) * big : product.unit === 'ml' ? int(2, 4) * 250 * big : int(2, 8) * 50 * big;
  }
  function item(product, qty, left, bought, place) {
    const it = { id: `demo-${n}-${++count}`, name: label(product), qty, unit: product.unit, expiry: iso(left), category: product.category, added: iso(bought), place };
    if (lowStock && rnd() < .6) { it.lowOn = true; it.lowAt = LOW[product.unit]; }
    return it;
  }

  // Day by day: buy products, and decide when each one is finished and how
  for (let day = from; day <= to; day += Math.max(1, p.every + int(-1, 1))) {
    active.add(day);
    for (const product of shuffle(products.filter(x => !(busy.get(x.name) >= day))).slice(0, p.buys + int(-1, 1))) {
      const frozen = product.category === 'Frozen' || (p.freeze && ['Meat & Fish', 'Bakery'].includes(product.category) && rnd() < p.freeze);
      const shelf = frozen ? Math.max(product.shelf, 90) : product.shelf, expiry = day + shelf;
      const wasted = rnd() < p.waste && shelf <= 30;
      const end = wasted ? expiry + int(-1, 4) : day + Math.max(1, Math.round(Math.min(shelf, 40) * (.35 + .65 * rnd())));
      busy.set(product.name, end);
      const full = amount(product);
      const it = item(product, full, expiry, day, frozen ? 'freezer' : 'fridge');
      if (end <= to) {
        active.add(end);
        removed.push({ id: 'r-' + it.id, name: it.name, date: iso(end), how: wasted ? 'wasted' : 'used', left: expiry - end });
      } else {
        // Still at home: part of it is gone already
        const step = it.unit === 'units' ? 1 : 50, rest = full * (end - to) / (end - day);
        it.qty = Math.max(step, Math.round(rest / step) * step);
        items.push(it);
      }
    }
  }
  for (let day = from; day <= to; day++) if (recipes.length && rnd() < p.cooks) {
    log.push({ id: recipes[int(0, recipes.length - 1)].id, date: iso(day) });
    active.add(day);
  }

  // The first two users show every state at once, one with English names and one with Hebrew names
  if (n <= 2) {
    const add = (name, qty, left, place = 'fridge') => {
      const product = PRODUCTS.find(x => x.name === name), i = items.findIndex(it => it.name === label(product));
      if (i !== -1) items.splice(i, 1);
      const it = item(product, qty, left, Math.min(-1, left - 3), place);
      if (lowStock) { it.lowOn = qty <= LOW[it.unit]; it.lowAt = LOW[it.unit]; }
      items.push(it);
    };
    add('Cottage cheese', 250, 0); add('Tomatoes', 4, 2); add('Bread', 1, -1); add('Milk', 200, 5);
    add('Eggs', 1, 12); add('Butter', 100, 20); add('Frozen peas', 100, 90, 'freezer'); add('Frozen vegetables', 800, 120, 'freezer');
  }

  const home = new Set(items.map(it => it.name));
  const shop = shuffle(products.filter(x => !home.has(label(x)))).slice(0, int(2, p.big ? 9 : 6))
    .map((x, i) => ({ id: `demo-${n}-s${i + 1}`, name: label(x), bought: rnd() < .3 }));
  const last = new Date(Math.min(now, date(to, int(8, 20))));
  return {
    user, persona, created: date(from, 8), updated: last, version: active.size,
    data: {
      fridge: {
        items, lastUpdated: last.toISOString(), cooking: { log },
        removed: removed.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0),
        favorites: shuffle(recipes).slice(0, int(0, 4)).map(r => ({ id: r.id })), diet: diets.slice(),
      },
      shop,
    },
  };
}

// lowStock: also set the alert fields lowOn and lowAt
export function makeUsers({ now = new Date(), lowStock = false } = {}) {
  const list = Object.entries(PERSONAS).flatMap(([name, p]) => Array(p.users).fill(name));
  return list.map((persona, i) => makeUser(i + 1, persona, now, lowStock));
}
