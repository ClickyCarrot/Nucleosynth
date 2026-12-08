import { createStore } from "./store.js";

// tool: "select", "erase", or a machine id from machines.json
// selected: null, or { x, y, kind } for the source whose menu is open
// money and unlocked are mirrored from the world a few times per second
export const ui = createStore({
	tool: "select",
	dir: 0,
	money: 0,
	unlocked: [],
	selected: null,
});

// Switching tools always closes any open menu
export function setTool(tool) {
	ui.set({ tool, selected: null });
}
