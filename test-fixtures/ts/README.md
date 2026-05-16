# ts fixture

Barrel re-export pattern. `index.ts` re-exports from `formatter.ts`. `app.ts` imports `formatName` from `./index` (the barrel) and from `greeter.ts`. Entry point: `app.ts` exports `handler` (Express-style).
