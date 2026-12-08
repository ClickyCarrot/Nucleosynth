import { render, html } from "../vendor/preact-htm.js";

import { TILE, GRID, STEP, AUTOSAVE_SECONDS } from "./config.js";
import { World } from "./core/world.js";
import { loadFromStorage, saveToStorage, resetSave } from "./core/save.js";
import { Camera } from "./render/camera.js";
import { Renderer } from "./render/renderer.js";
import { Input } from "./input.js";
import { ui } from "./state.js";
import { App } from "./ui/App.js";

const world = new World();
loadFromStorage(world);

const canvas = document.getElementById("game");
Renderer.init(canvas);
Camera.x = (GRID * TILE) / 2;
Camera.y = (GRID * TILE) / 2;
Input.init(canvas, world, Camera);

// Mirror the parts of the world the UI needs, only when they change
function syncUI() {
	const money = Math.floor(world.money);
	const s = ui.get();
	if (money !== s.money || world.unlocked.size !== s.unlocked.length) {
		ui.set({ money, unlocked: [...world.unlocked] });
	}
}

// Fill the store BEFORE the first render so the UI starts with real values
syncUI();
render(html`<${App} world=${world} />`, document.getElementById("ui"));
setInterval(syncUI, 100);

// Autosave
setInterval(() => saveToStorage(world), AUTOSAVE_SECONDS * 1000);
window.addEventListener("beforeunload", () => saveToStorage(world));

// Debug helpers: use `game.world.money = 9999` or `game.reset()` in the console
window.game = {
	world,
	reset() {
		resetSave();
		location.reload();
	},
};

// Fixed timestep simulation, separate from rendering
let acc = 0;
let last = performance.now();

function frame(now) {
	acc += Math.min((now - last) / 1000, 0.5);
	last = now;

	while (acc >= STEP) {
		world.tick(STEP);
		acc -= STEP;
	}

	Renderer.render(world, Camera, { hover: Input.hover, ...ui.get() });
	requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
