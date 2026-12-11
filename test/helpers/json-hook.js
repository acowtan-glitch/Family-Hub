// grocery.js does `import KM from './grocery-rules.json'` without an import attribute (Vite allows it, Node does not).
// This hook adds `with { type: 'json' }` to every .json import so meals.js / recipes.js can be loaded in tests.
// Register it BEFORE importing those modules, with a dynamic import (static imports are all loaded up front).
import { registerHooks } from 'node:module';

const asJson = ctx => ({ ...ctx, importAttributes: { ...(ctx.importAttributes || {}), type: 'json' } });
registerHooks({
  resolve(specifier, context, nextResolve) {
    const r = nextResolve(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: asJson(context).importAttributes } : r;
  },
  load(url, context, nextLoad) {
    return nextLoad(url, url.endsWith('.json') ? asJson(context) : context);
  },
});
