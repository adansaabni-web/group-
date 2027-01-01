/* FridgeWise static data: common products (for autocomplete + default expiry)
   and the built-in recipe collection used by "What Should I Cook Today?". */

window.FW = window.FW || {};

FW.CATEGORIES = ["Dairy", "Vegetables", "Fruit", "Meat & Fish", "Eggs", "Bakery", "Pantry", "Sauces", "Frozen", "Other"];

// shelf = default days until expiry when added today
FW.PRODUCTS = [
  { name: "Milk", category: "Dairy", shelf: 7, unit: "ml" },
  { name: "Cottage cheese", category: "Dairy", shelf: 7, unit: "g" },
  { name: "Yellow cheese", category: "Dairy", shelf: 21, unit: "g" },
  { name: "Feta cheese", category: "Dairy", shelf: 14, unit: "g" },
  { name: "Cream cheese", category: "Dairy", shelf: 14, unit: "g" },
  { name: "Mozzarella", category: "Dairy", shelf: 10, unit: "g" },
  { name: "Parmesan", category: "Dairy", shelf: 30, unit: "g" },
  { name: "Yogurt", category: "Dairy", shelf: 14, unit: "units" },
  { name: "Butter", category: "Dairy", shelf: 30, unit: "g" },
  { name: "Cream", category: "Dairy", shelf: 10, unit: "ml" },
  { name: "Eggs", category: "Eggs", shelf: 21, unit: "units" },
  { name: "Tomatoes", category: "Vegetables", shelf: 6, unit: "units" },
  { name: "Cucumbers", category: "Vegetables", shelf: 7, unit: "units" },
  { name: "Onion", category: "Vegetables", shelf: 30, unit: "units" },
  { name: "Garlic", category: "Vegetables", shelf: 30, unit: "units" },
  { name: "Bell pepper", category: "Vegetables", shelf: 7, unit: "units" },
  { name: "Carrots", category: "Vegetables", shelf: 21, unit: "units" },
  { name: "Potatoes", category: "Vegetables", shelf: 30, unit: "units" },
  { name: "Zucchini", category: "Vegetables", shelf: 7, unit: "units" },
  { name: "Spinach", category: "Vegetables", shelf: 4, unit: "g" },
  { name: "Lettuce", category: "Vegetables", shelf: 5, unit: "units" },
  { name: "Mushrooms", category: "Vegetables", shelf: 5, unit: "g" },
  { name: "Broccoli", category: "Vegetables", shelf: 5, unit: "units" },
  { name: "Lemon", category: "Fruit", shelf: 21, unit: "units" },
  { name: "Bananas", category: "Fruit", shelf: 5, unit: "units" },
  { name: "Apples", category: "Fruit", shelf: 21, unit: "units" },
  { name: "Avocado", category: "Fruit", shelf: 4, unit: "units" },
  { name: "Chicken breast", category: "Meat & Fish", shelf: 2, unit: "g" },
  { name: "Ground beef", category: "Meat & Fish", shelf: 2, unit: "g" },
  { name: "Salmon", category: "Meat & Fish", shelf: 2, unit: "g" },
  { name: "Tuna (canned)", category: "Pantry", shelf: 365, unit: "units" },
  { name: "Bread", category: "Bakery", shelf: 4, unit: "units" },
  { name: "Pita", category: "Bakery", shelf: 4, unit: "units" },
  { name: "Tortillas", category: "Bakery", shelf: 14, unit: "units" },
  { name: "Pasta", category: "Pantry", shelf: 365, unit: "g" },
  { name: "Rice", category: "Pantry", shelf: 365, unit: "g" },
  { name: "Flour", category: "Pantry", shelf: 180, unit: "g" },
  { name: "Oats", category: "Pantry", shelf: 180, unit: "g" },
  { name: "Lentils", category: "Pantry", shelf: 365, unit: "g" },
  { name: "Chickpeas (canned)", category: "Pantry", shelf: 365, unit: "units" },
  { name: "Tomato sauce", category: "Sauces", shelf: 7, unit: "ml" },
  { name: "Tahini", category: "Sauces", shelf: 60, unit: "g" },
  { name: "Frozen peas", category: "Frozen", shelf: 180, unit: "g" },
  { name: "Frozen vegetables", category: "Frozen", shelf: 180, unit: "g" }
];

// Where a product is kept. The first place is the default (see placeOf() in logic.js).
// index.html has a filter button and a form button for each place.
FW.PLACES = [
  { id: "fridge", label: "Fridge", emoji: "🧊" },
  { id: "freezer", label: "Freezer", emoji: "❄️" }
];

// Emoji icons (UI only). Products by lowercase name, with a category fallback.
FW.CATEGORY_EMOJI = {
  "Dairy": "🥛", "Vegetables": "🥬", "Fruit": "🍎", "Meat & Fish": "🍗", "Eggs": "🥚",
  "Bakery": "🍞", "Pantry": "🫙", "Sauces": "🥫", "Frozen": "🧊", "Other": "🛒"
};
FW.PRODUCT_EMOJI = {
  "milk": "🥛", "cottage cheese": "🥣", "yellow cheese": "🧀", "feta cheese": "🧀", "cream cheese": "🧀",
  "mozzarella": "🧀", "parmesan": "🧀", "yogurt": "🥣", "butter": "🧈", "cream": "🥛", "eggs": "🥚",
  "tomatoes": "🍅", "cucumbers": "🥒", "onion": "🧅", "garlic": "🧄", "bell pepper": "🫑", "carrots": "🥕",
  "potatoes": "🥔", "zucchini": "🥒", "spinach": "🥬", "lettuce": "🥬", "mushrooms": "🍄", "broccoli": "🥦",
  "lemon": "🍋", "bananas": "🍌", "apples": "🍎", "avocado": "🥑", "chicken breast": "🍗", "ground beef": "🥩",
  "salmon": "🐟", "tuna (canned)": "🐟", "bread": "🍞", "pita": "🫓", "tortillas": "🫓", "pasta": "🍝",
  "rice": "🍚", "flour": "🌾", "oats": "🌾", "lentils": "🫘", "chickpeas (canned)": "🫘", "tomato sauce": "🥫",
  "tahini": "🫙", "frozen peas": "🫛", "frozen vegetables": "🧊"
};
FW.RECIPE_EMOJI = {
  "shakshuka": "🍳", "cheese-omelette": "🍳", "cottage-pan-pie": "🥧", "pasta-tomato-cheese": "🍝",
  "pasta-tomato": "🍝", "israeli-salad": "🥗", "greek-salad": "🥗", "toast": "🥪", "quesadilla": "🌮",
  "french-toast": "🍞", "pancakes": "🥞", "banana-oats": "🥣", "tuna-salad": "🥗", "tuna-pasta": "🍝",
  "chicken-rice": "🍛", "chicken-stirfry": "🥘", "bolognese": "🍝", "salmon-potatoes": "🐟",
  "lentil-soup": "🍲", "hummus-bowl": "🥙", "veg-fried-rice": "🍚", "mushroom-pasta": "🍝",
  "spinach-omelette": "🍳", "zucchini-fritters": "🥞", "potato-omelette": "🥔", "yogurt-bowl": "🥣",
  "avocado-toast": "🥑", "broccoli-cheese": "🥦"
};

// Map alternative spellings to a canonical ingredient name (all lowercase).
FW.ALIASES = {
  "cottage": "cottage cheese",
  "yellow cheese": "cheese", "cheddar": "cheese", "mozzarella": "cheese", "gouda": "cheese",
  "egg": "eggs",
  "tomato": "tomatoes", "cherry tomatoes": "tomatoes",
  "cucumber": "cucumbers",
  "onions": "onion",
  "garlic cloves": "garlic",
  "pepper": "bell pepper", "peppers": "bell pepper", "bell peppers": "bell pepper",
  "carrot": "carrots",
  "potato": "potatoes",
  "banana": "bananas",
  "apple": "apples",
  "lemons": "lemon",
  "mushroom": "mushrooms",
  "spaghetti": "pasta", "penne": "pasta", "noodles": "pasta",
  "tuna (canned)": "tuna", "canned tuna": "tuna",
  "chickpeas (canned)": "chickpeas",
  "chicken": "chicken breast",
  "minced beef": "ground beef",
  "frozen peas": "peas",
  "pitas": "pita", "pita bread": "pita",
  "tortilla": "tortillas", "wraps": "tortillas",
  "frozen vegetables": "vegetables mix",
  "passata": "tomato sauce"
};

// Pantry staples we assume most people have; shown as "assumed" not "missing".
FW.STAPLES = ["salt", "black pepper", "oil", "olive oil", "water", "sugar", "spices"];

// Diet preferences. "avoid" lists every ingredient that breaks the diet (oats often contain traces of gluten).
// A new ingredient that breaks one of them must be added here.
FW.DIETS = [
  { id: "vegan", label: "Vegan", emoji: "🌿",
    avoid: ["milk", "cottage cheese", "cheese", "feta cheese", "cream cheese", "parmesan", "yogurt", "butter", "cream",
      "eggs", "chicken breast", "ground beef", "salmon", "tuna"] },
  { id: "gluten-free", label: "Gluten-free", emoji: "🌾",
    avoid: ["bread", "pita", "tortillas", "pasta", "flour", "oats"] }
];

// Recipes. servings: how many people the amounts are for.
// ingredients: {n: name, q: amount, u: unit, opt: true if optional}. u is one of units, g, ml, tbsp, tsp, cloves, slices, cans.
// Without q the ingredient is "to taste" and never scaled. Keep amounts out of the steps: they would not change with the servings.
// Staples are listed for completeness.
// Diet tags: "vegetarian", "vegan", "gluten-free", "meat", "fish". Tag "vegan" or "gluten-free" only if every
// required ingredient fits; optional ones that don't fit are shown as "without ..." (FW.DIETS).
FW.RECIPES = [
  { id: "shakshuka", name: "Shakshuka", minutes: 25, servings: 2, tags: ["vegetarian", "gluten-free"],
    ingredients: [{ n: "eggs", q: 4, u: "units" }, { n: "tomatoes", q: 5, u: "units" }, { n: "onion", q: 1, u: "units" },
      { n: "garlic", q: 2, u: "cloves", opt: true }, { n: "bell pepper", q: 1, u: "units", opt: true },
      { n: "feta cheese", q: 50, u: "g", opt: true }, { n: "olive oil", q: 2, u: "tbsp" }, { n: "salt" },
      { n: "spices" }],
    steps: ["Sauté chopped onion (and pepper) in olive oil.", "Add chopped tomatoes and garlic, simmer 10 min with salt and spices.", "Make wells, crack in the eggs, cover and cook 5–7 min.", "Top with crumbled feta if you have it."] },
  { id: "cheese-omelette", name: "Cheese omelette", minutes: 10, servings: 1, tags: ["vegetarian", "quick", "gluten-free"],
    ingredients: [{ n: "eggs", q: 2, u: "units" }, { n: "cheese", q: 30, u: "g" },
      { n: "milk", q: 1, u: "tbsp", opt: true }, { n: "butter", q: 10, u: "g", opt: true }, { n: "salt" }],
    steps: ["Whisk eggs with a splash of milk and a pinch of salt.", "Melt butter in a pan, pour in the eggs.", "Add grated cheese, fold when set."] },
  { id: "cottage-pan-pie", name: "Cottage cheese pan pie (pashtida)", minutes: 20, servings: 4, tags: ["vegetarian", "quick", "gluten-free"],
    ingredients: [{ n: "cottage cheese", q: 500, u: "g" }, { n: "eggs", q: 3, u: "units" },
      { n: "tomatoes", q: 1, u: "units", opt: true }, { n: "cheese", q: 50, u: "g", opt: true },
      { n: "flour", q: 2, u: "tbsp", opt: true }, { n: "salt" }, { n: "black pepper" }],
    steps: ["Mix cottage cheese, eggs, flour, salt and pepper.", "Pour into an oiled pan, top with tomato slices and grated cheese.", "Cover and cook on low heat 12–15 min until set."] },
  { id: "pasta-tomato-cheese", name: "Pasta with creamy tomato & cheese sauce", minutes: 20, servings: 2, tags: ["vegetarian", "quick"],
    ingredients: [{ n: "pasta", q: 200, u: "g" }, { n: "tomatoes", q: 4, u: "units" },
      { n: "cottage cheese", q: 125, u: "g" }, { n: "garlic", q: 2, u: "cloves" },
      { n: "cheese", q: 30, u: "g", opt: true }, { n: "olive oil", q: 1, u: "tbsp" }, { n: "salt" }],
    steps: ["Cook pasta in salted water.", "Sauté garlic in olive oil, add chopped tomatoes and cook 5 min.", "Stir in cottage cheese until creamy, season.", "Toss with pasta, top with grated cheese."] },
  { id: "pasta-tomato", name: "Simple tomato pasta", minutes: 20, servings: 2, tags: ["vegetarian", "vegan", "quick"],
    ingredients: [{ n: "pasta", q: 200, u: "g" }, { n: "tomato sauce", q: 250, u: "ml" },
      { n: "garlic", q: 2, u: "cloves", opt: true }, { n: "onion", q: 1, u: "units", opt: true },
      { n: "parmesan", q: 20, u: "g", opt: true }],
    steps: ["Cook pasta.", "Warm tomato sauce with sautéed onion and garlic.", "Mix and serve with parmesan."] },
  { id: "israeli-salad", name: "Israeli salad", minutes: 10, servings: 2, tags: ["vegetarian", "vegan", "quick", "gluten-free"],
    ingredients: [{ n: "tomatoes", q: 3, u: "units" }, { n: "cucumbers", q: 3, u: "units" },
      { n: "onion", q: 0.5, u: "units", opt: true }, { n: "lemon", q: 0.5, u: "units", opt: true },
      { n: "olive oil", q: 1, u: "tbsp" }, { n: "salt" }],
    steps: ["Dice tomatoes, cucumbers and onion finely.", "Dress with lemon juice, olive oil and salt."] },
  { id: "greek-salad", name: "Greek salad", minutes: 10, servings: 2, tags: ["vegetarian", "quick", "gluten-free"],
    ingredients: [{ n: "tomatoes", q: 3, u: "units" }, { n: "cucumbers", q: 2, u: "units" },
      { n: "feta cheese", q: 100, u: "g" }, { n: "onion", q: 0.5, u: "units", opt: true },
      { n: "bell pepper", q: 1, u: "units", opt: true }, { n: "olive oil", q: 2, u: "tbsp" }],
    steps: ["Chop vegetables into chunks.", "Top with feta, drizzle olive oil, season."] },
  { id: "toast", name: "Cheese & tomato toast", minutes: 8, servings: 1, tags: ["vegetarian", "quick"],
    ingredients: [{ n: "bread", q: 2, u: "slices" }, { n: "cheese", q: 50, u: "g" },
      { n: "tomatoes", q: 0.5, u: "units", opt: true }, { n: "butter", q: 10, u: "g", opt: true }],
    steps: ["Butter the bread, add cheese and tomato slices.", "Toast in a pan or oven until the cheese melts."] },
  { id: "quesadilla", name: "Quick quesadilla", minutes: 10, servings: 1, tags: ["vegetarian", "quick"],
    ingredients: [{ n: "tortillas", q: 1, u: "units" }, { n: "cheese", q: 60, u: "g" },
      { n: "bell pepper", q: 0.5, u: "units", opt: true }, { n: "onion", q: 0.25, u: "units", opt: true },
      { n: "avocado", q: 0.5, u: "units", opt: true }],
    steps: ["Fill a tortilla with cheese and sliced veg.", "Fold and toast in a dry pan 2 min per side.", "Serve with sliced avocado."] },
  { id: "french-toast", name: "French toast", minutes: 15, servings: 2, tags: ["vegetarian", "quick"],
    ingredients: [{ n: "bread", q: 4, u: "slices" }, { n: "eggs", q: 2, u: "units" }, { n: "milk", q: 120, u: "ml" },
      { n: "butter", q: 10, u: "g", opt: true }, { n: "sugar", q: 1, u: "tbsp" }],
    steps: ["Whisk eggs, milk and a little sugar.", "Soak bread slices, fry in butter until golden."] },
  { id: "pancakes", name: "Pancakes", minutes: 20, servings: 4, tags: ["vegetarian"],
    ingredients: [{ n: "flour", q: 250, u: "g" }, { n: "eggs", q: 2, u: "units" }, { n: "milk", q: 300, u: "ml" },
      { n: "butter", q: 20, u: "g", opt: true }, { n: "bananas", q: 2, u: "units", opt: true },
      { n: "sugar", q: 1, u: "tbsp" }],
    steps: ["Mix flour, eggs, milk and sugar into a batter.", "Fry ladles of batter in a buttered pan, flip when bubbles form.", "Serve with sliced banana."] },
  { id: "banana-oats", name: "Banana oatmeal", minutes: 8, servings: 1, tags: ["vegetarian", "quick"],
    ingredients: [{ n: "oats", q: 50, u: "g" }, { n: "milk", q: 250, u: "ml" }, { n: "bananas", q: 1, u: "units" },
      { n: "apples", q: 0.5, u: "units", opt: true }],
    steps: ["Simmer oats in milk for 5 min.", "Top with mashed or sliced banana (and diced apple)."] },
  { id: "tuna-salad", name: "Tuna salad", minutes: 10, servings: 2, tags: ["quick", "gluten-free", "fish"],
    ingredients: [{ n: "tuna", q: 2, u: "cans" }, { n: "cucumbers", q: 2, u: "units", opt: true },
      { n: "onion", q: 0.5, u: "units", opt: true }, { n: "eggs", q: 2, u: "units", opt: true },
      { n: "lemon", q: 0.5, u: "units", opt: true }, { n: "olive oil", q: 1, u: "tbsp" }, { n: "salt" }],
    steps: ["Drain tuna, mix with diced cucumber and onion.", "Add chopped boiled egg, lemon, olive oil and salt."] },
  { id: "tuna-pasta", name: "Tuna pasta", minutes: 15, servings: 2, tags: ["quick", "fish"],
    ingredients: [{ n: "pasta", q: 200, u: "g" }, { n: "tuna", q: 1, u: "cans" },
      { n: "tomato sauce", q: 200, u: "ml", opt: true }, { n: "garlic", q: 2, u: "cloves", opt: true },
      { n: "lemon", q: 0.5, u: "units", opt: true }],
    steps: ["Cook pasta.", "Warm tuna with garlic and tomato sauce (or lemon and olive oil).", "Toss together."] },
  { id: "chicken-rice", name: "Chicken & rice bowl", minutes: 30, servings: 2, tags: ["gluten-free", "meat"],
    ingredients: [{ n: "chicken breast", q: 300, u: "g" }, { n: "rice", q: 150, u: "g" },
      { n: "onion", q: 1, u: "units", opt: true }, { n: "bell pepper", q: 1, u: "units", opt: true },
      { n: "carrots", q: 1, u: "units", opt: true }, { n: "oil", q: 2, u: "tbsp" }],
    steps: ["Cook rice.", "Slice chicken, season and pan-fry 6–8 min.", "Stir-fry sliced veg, combine over rice."] },
  { id: "chicken-stirfry", name: "Chicken veggie stir-fry", minutes: 20, servings: 2, tags: ["quick", "gluten-free", "meat"],
    ingredients: [{ n: "chicken breast", q: 300, u: "g" }, { n: "bell pepper", q: 1, u: "units" },
      { n: "onion", q: 1, u: "units" }, { n: "carrots", q: 1, u: "units", opt: true },
      { n: "broccoli", q: 0.5, u: "units", opt: true }, { n: "garlic", q: 2, u: "cloves", opt: true },
      { n: "oil", q: 2, u: "tbsp" }],
    steps: ["Cut chicken and vegetables into strips.", "Stir-fry chicken on high heat, then add veg and garlic.", "Season and serve, optionally with rice."] },
  { id: "bolognese", name: "Spaghetti bolognese", minutes: 35, servings: 4, tags: ["meat"],
    ingredients: [{ n: "pasta", q: 400, u: "g" }, { n: "ground beef", q: 500, u: "g" },
      { n: "tomato sauce", q: 500, u: "ml" }, { n: "onion", q: 1, u: "units" },
      { n: "garlic", q: 2, u: "cloves", opt: true }, { n: "carrots", q: 1, u: "units", opt: true }],
    steps: ["Brown onion, carrot and beef.", "Add garlic and tomato sauce, simmer 20 min.", "Serve over cooked pasta."] },
  { id: "salmon-potatoes", name: "Baked salmon with potatoes", minutes: 35, servings: 2, tags: ["gluten-free", "fish"],
    ingredients: [{ n: "salmon", q: 300, u: "g" }, { n: "potatoes", q: 4, u: "units" },
      { n: "lemon", q: 0.5, u: "units", opt: true }, { n: "garlic", q: 2, u: "cloves", opt: true },
      { n: "olive oil", q: 2, u: "tbsp" }, { n: "salt" }],
    steps: ["Cube potatoes, toss with oil and salt, roast at 200°C for 15 min.", "Add salmon with lemon and garlic, roast 12–15 min more."] },
  { id: "lentil-soup", name: "Red lentil soup", minutes: 30, servings: 4, tags: ["vegetarian", "vegan", "gluten-free"],
    ingredients: [{ n: "lentils", q: 250, u: "g" }, { n: "onion", q: 1, u: "units" },
      { n: "carrots", q: 2, u: "units", opt: true }, { n: "garlic", q: 3, u: "cloves", opt: true },
      { n: "lemon", q: 0.5, u: "units", opt: true }, { n: "water", q: 1000, u: "ml" }],
    steps: ["Sauté onion, carrot and garlic.", "Add lentils and water, simmer 20 min.", "Blend, season and finish with lemon."] },
  { id: "hummus-bowl", name: "Warm chickpea & tahini bowl", minutes: 15, servings: 2, tags: ["vegetarian", "vegan", "quick", "gluten-free"],
    ingredients: [{ n: "chickpeas", q: 1, u: "cans" }, { n: "tahini", q: 80, u: "g" },
      { n: "lemon", q: 0.5, u: "units", opt: true }, { n: "pita", q: 2, u: "units", opt: true },
      { n: "tomatoes", q: 1, u: "units", opt: true }, { n: "garlic", q: 1, u: "cloves", opt: true },
      { n: "water", q: 60, u: "ml" }, { n: "salt" }],
    steps: ["Warm chickpeas with garlic.", "Mix tahini with lemon, water and salt into a sauce.", "Serve chickpeas with tahini, chopped tomato and pita."] },
  { id: "veg-fried-rice", name: "Vegetable fried rice", minutes: 20, servings: 2, tags: ["vegetarian", "quick", "gluten-free"],
    ingredients: [{ n: "rice", q: 150, u: "g" }, { n: "eggs", q: 2, u: "units" },
      { n: "vegetables mix", q: 150, u: "g", opt: true }, { n: "peas", q: 50, u: "g", opt: true },
      { n: "carrots", q: 1, u: "units", opt: true }, { n: "onion", q: 1, u: "units", opt: true },
      { n: "oil", q: 2, u: "tbsp" }],
    steps: ["Use leftover or freshly cooked rice.", "Stir-fry onion and veg, push aside and scramble eggs.", "Add rice, mix and season."] },
  { id: "mushroom-pasta", name: "Creamy mushroom pasta", minutes: 20, servings: 2, tags: ["vegetarian", "quick"],
    ingredients: [{ n: "pasta", q: 200, u: "g" }, { n: "mushrooms", q: 250, u: "g" }, { n: "cream", q: 200, u: "ml" },
      { n: "garlic", q: 2, u: "cloves", opt: true }, { n: "parmesan", q: 20, u: "g", opt: true }],
    steps: ["Cook pasta.", "Sauté mushrooms and garlic, pour in cream and reduce 3 min.", "Toss with pasta and parmesan."] },
  { id: "spinach-omelette", name: "Spinach & feta omelette", minutes: 10, servings: 1, tags: ["vegetarian", "quick", "gluten-free"],
    ingredients: [{ n: "eggs", q: 2, u: "units" }, { n: "spinach", q: 60, u: "g" },
      { n: "feta cheese", q: 30, u: "g", opt: true }, { n: "onion", q: 0.25, u: "units", opt: true }],
    steps: ["Wilt spinach (and onion) in a pan.", "Pour in whisked eggs, crumble feta on top, fold when set."] },
  { id: "zucchini-fritters", name: "Zucchini fritters", minutes: 25, servings: 2, tags: ["vegetarian"],
    ingredients: [{ n: "zucchini", q: 3, u: "units" }, { n: "eggs", q: 1, u: "units" }, { n: "flour", q: 60, u: "g" },
      { n: "feta cheese", q: 50, u: "g", opt: true }, { n: "garlic", q: 1, u: "cloves", opt: true },
      { n: "oil", q: 3, u: "tbsp" }, { n: "salt" }],
    steps: ["Grate zucchini, salt and squeeze out water.", "Mix with egg, flour, feta and garlic.", "Fry spoonfuls 3 min per side."] },
  { id: "potato-omelette", name: "Potato & onion tortilla", minutes: 30, servings: 4, tags: ["vegetarian", "gluten-free"],
    ingredients: [{ n: "potatoes", q: 4, u: "units" }, { n: "eggs", q: 6, u: "units" }, { n: "onion", q: 1, u: "units" },
      { n: "olive oil", q: 4, u: "tbsp" }],
    steps: ["Slice potatoes and onion thinly, cook slowly in olive oil until soft.", "Mix with beaten eggs, return to the pan and cook on low.", "Flip with a plate and cook the other side."] },
  { id: "yogurt-bowl", name: "Yogurt fruit bowl", minutes: 5, servings: 1, tags: ["vegetarian", "quick", "gluten-free"],
    ingredients: [{ n: "yogurt", q: 1, u: "units" }, { n: "bananas", q: 0.5, u: "units", opt: true },
      { n: "apples", q: 0.5, u: "units", opt: true }, { n: "oats", q: 2, u: "tbsp", opt: true }],
    steps: ["Spoon yogurt into a bowl.", "Top with sliced fruit and a handful of oats."] },
  { id: "avocado-toast", name: "Avocado & egg toast", minutes: 10, servings: 1, tags: ["vegetarian", "quick", "vegan"],
    ingredients: [{ n: "bread", q: 2, u: "slices" }, { n: "avocado", q: 0.5, u: "units" },
      { n: "eggs", q: 1, u: "units", opt: true }, { n: "lemon", q: 0.25, u: "units", opt: true },
      { n: "tomatoes", q: 0.5, u: "units", opt: true }, { n: "salt" }],
    steps: ["Toast the bread.", "Mash avocado with lemon and salt, spread on toast.", "Top with a fried egg or tomato slices."] },
  { id: "broccoli-cheese", name: "Broccoli cheese bake", minutes: 30, servings: 4, tags: ["vegetarian", "gluten-free"],
    ingredients: [{ n: "broccoli", q: 2, u: "units" }, { n: "cheese", q: 150, u: "g" },
      { n: "cream", q: 200, u: "ml", opt: true }, { n: "milk", q: 150, u: "ml", opt: true },
      { n: "eggs", q: 1, u: "units", opt: true }],
    steps: ["Blanch broccoli florets 3 min.", "Place in a dish, pour over cream (or milk + egg), top with cheese.", "Bake at 200°C for 15–20 min."] }
];

/* Daily Boost: kind, motivating words, a new one every day. Not tasks or rules: they should make people
   smile and feel like cooking. Never comment on weight, body or how much someone eats. */
FW.BOOSTS = [
  { emoji: "☀️", title: "Today is going to be a good day", text: "Start with something tasty and take it from there." },
  { emoji: "💙", title: "You deserve a good meal", text: "Take a few minutes just for you. You're worth it." },
  { emoji: "🌟", title: "You're doing better than you think", text: "Every meal you make at home is a little win." },
  { emoji: "🍳", title: "Hello, chef!", text: "Something delicious is about to happen in your kitchen." },
  { emoji: "🌈", title: "Add some colour to your day", text: "Bright food, bright mood. Enjoy every bite!" },
  { emoji: "💪", title: "Good food, good energy", text: "Give yourself the fuel for everything you want to do today." },
  { emoji: "😊", title: "Smile, you've got this", text: "Whatever today brings, you can handle it." },
  { emoji: "🎶", title: "Put on your favourite song", text: "Cooking is more fun when you dance a little." },
  { emoji: "🌱", title: "Small steps, big change", text: "Nobody is perfect, and you don't have to be. Keep going!" },
  { emoji: "🏡", title: "Nothing beats homemade", text: "You already have what it takes to make something great." },
  { emoji: "🤗", title: "Be kind to yourself today", text: "Eat well, rest a little, and be proud of yourself." },
  { emoji: "✨", title: "Make today delicious", text: "A simple meal can turn an ordinary day into a lovely one." }
];

// The same, about a product that should be eaten soon. {name} is the product.
FW.FOOD_BOOSTS = [
  { title: "It's time for {name}!", text: "Something delicious is waiting in your fridge. Enjoy it today!" },
  { title: "Today's star: {name}", text: "Fresh, tasty and all yours. What will you make with it?" },
  { title: "{name}? Yes, please!", text: "Treat yourself to something good. You'll be glad you did." }
];
