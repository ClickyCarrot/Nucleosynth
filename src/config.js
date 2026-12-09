export const TILE = 48;
export const GRID = 100;
export const STEP = 1 / 60; // simulation runs at 60 ticks per second
export const START_MONEY = 200;
export const AUTOSAVE_SECONDS = 10;

// Belt item sizes. ITEM_SIZE is the base sprite size in px, and ITEM_SCALE multiplies it per
// item category. The renderer draws with these and tiles.js uses them to decide where a
// blocked item stops, so changing a number here fixes both at once.
export const ITEM_SIZE = 18;
export const ITEM_SCALE = { particle: 0.85, element: 1, compound: 1.3 };
