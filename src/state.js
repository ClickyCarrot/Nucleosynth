import { createStore } from "./store.js";

// Money and unlocks are mirrored from the world.
export const ui = createStore({
	screen: "menu",
	tool: "select",
	dir: 0,
	money: 0,
	unlocked: [],
	selected: null,
	menuSavedAt: null,
});

export function setTool(tool) {
	ui.set({ tool, selected: null });
}
