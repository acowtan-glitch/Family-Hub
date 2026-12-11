import { test } from 'node:test';
import assert from 'node:assert/strict';
// recipes.js -> meals.js -> grocery.js imports a JSON file without an import attribute: add one before loading.
await import('./helpers/json-hook.js');
const { parseIngredient, scaleRecipe } = await import('../src/recipes.js');

const pick = (line, keys = ['name', 'qty', 'unit', 'staple']) => { const p = parseIngredient(line); return Object.fromEntries(keys.map(k => [k, p[k]])); };

test('parseIngredient: units, bracketed metric sizes and notes', () => {
  assert.deepEqual(pick('1 1/2 cups (360 ml) chicken stock, divided'), { name: 'chicken stock', qty: 360, unit: 'ml', staple: false });
  assert.deepEqual(pick('1 (400 g) can diced tomatoes'), { name: 'diced tomatoes', qty: 400, unit: 'g', staple: false });
  assert.deepEqual(pick('½ cup milk'), { name: 'milk', qty: 120, unit: 'ml', staple: false });
});

test('parseIngredient: counts, ranges, amounts at the end', () => {
  assert.deepEqual(pick('2 onions'), { name: 'onions', qty: 2, unit: 'each', staple: false });
  assert.deepEqual(pick('2-3 carrots'), { name: 'carrots', qty: 2.5, unit: 'each', staple: false });
  assert.deepEqual(pick('chicken thighs 1.5 lb'), { name: 'chicken thighs', qty: 680, unit: 'g', staple: false });
});

test('parseIngredient: garlic cloves become grams; staples are flagged', () => {
  assert.deepEqual(pick('3 cloves garlic, minced'), { name: 'garlic', qty: 15, unit: 'g', staple: false });
  assert.deepEqual(pick('salt to taste'), { name: 'salt', qty: null, unit: null, staple: true });
  assert.equal(parseIngredient('2 tbsp olive oil').staple, true);
  assert.equal(parseIngredient('1 cup (240 ml) chicken stock').text, '1 cup (240 ml) chicken stock');
});

test('scaleRecipe scales to our servings and estimates missing amounts', () => {
  const r = { servings: 2, ingredients: ['2 onions', '200 g rice', 'salt'] };
  const s = scaleRecipe(r, 4);
  assert.deepEqual(s[0], { name: 'onions', qty: 4, unit: 'each', staple: false });
  assert.deepEqual(s[1], { name: 'rice', qty: 400, unit: 'g', staple: false });
  assert.equal(s[2].name, 'salt');
  assert.equal(s[2].est, true);
  assert.equal(s[2].staple, true);
  // no servings given -> assumed 4; pieces round to quarters, never below 1/4
  const half = scaleRecipe({ ingredients: ['1 onion'] }, 1);
  assert.equal(half[0].qty, 0.25);
});
