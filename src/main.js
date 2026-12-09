import { render, html } from "../vendor/preact-htm.js";
import { TILE, GRID, STEP, AUTOSAVE_SECONDS } from "./config.js";
import { World } from "./core/world.js";
import { createSave, loadSave, saveToStorage, resetSave } from "./core/save.js";
import { Camera } from "./render/camera.js";
import { Renderer } from "./render/renderer.js";
import { Input } from "./input.js";
import { ui } from "./state.js";
import { App } from "./ui/App.js";
import { createTutorialState, updateTutorial } from "./tutorial.js";

const world = new World();
const canvas = document.getElementById("game");

Renderer.init(canvas);

Camera.x = (GRID * TILE) / 2;
Camera.y = (GRID * TILE) / 2;

let inputInitialized = false;
let acc = 0;
let last = performance.now();

ui.set({
	screen: "menu",
	selected: null,
	menuSavedAt: null,
});

function syncUI() {
	const money = Math.floor(world.money);
	const unlocked = [...world.unlocked];
	const current = ui.get();

	const unlocksChanged =
		unlocked.length !== current.unlocked.length ||
		unlocked.some((id) => !current.unlocked.includes(id));

	if (money !== current.money || unlocksChanged) {
		ui.set({ money, unlocked });
	}
}

function enterGame() {
	Camera.x = (GRID * TILE) / 2;
	Camera.y = (GRID * TILE) / 2;
	Input.hover = null;

	Renderer.lastItems.clear();
	Renderer.sinks = [];
	Renderer.lastSinkTime = null;

	if (!inputInitialized) {
		Input.init(canvas, world, Camera);
		inputInitialized = true;
	}

	ui.set({
		screen: "game",
		tool: "select",
		dir: 0,
		selected: null,
		menuSavedAt: null,
		money: Math.floor(world.money),
		unlocked: [...world.unlocked],
	});

	acc = 0;
	last = performance.now();
}

function onLoadSave(id) {
	loadSave(id, world);
	enterGame();
}

function onNewGame(name, tutorialsEnabled = true) {
	const fresh = new World();
	fresh.tutorial = createTutorialState(tutorialsEnabled);

	createSave(name, fresh);

	world.tiles = fresh.tiles;
	world.money = fresh.money;
	world.unlocked = fresh.unlocked;
	world.tickId = fresh.tickId;
	world.transfers = fresh.transfers;
	world.transferSpeed = fresh.transferSpeed;
	world.tutorial = fresh.tutorial;
	world.version++;

	enterGame();
}

function onMainMenu() {
	if (ui.get().screen !== "game") return;

	if (!saveToStorage(world)) {
		throw new Error("The active save could not be found. Your factory is still open.");
	}

	Input.hover = null;

	ui.set({
		screen: "menu",
		tool: "select",
		selected: null,
		menuSavedAt: Date.now(),
	});

	acc = 0;
	last = performance.now();
}

function saveActiveGame() {
	if (ui.get().screen !== "game") return;

	try {
		if (!saveToStorage(world)) {
			throw new Error("The active save could not be found.");
		}
	} catch (err) {
		console.error("Could not save factory:", err);
	}
}

syncUI();

render(
	html`
		<${App}
			world=${world}
			onLoadSave=${onLoadSave}
			onNewGame=${onNewGame}
			onMainMenu=${onMainMenu}
		/>
	`,
	document.getElementById("ui"),
);

setInterval(syncUI, 100);
setInterval(saveActiveGame, AUTOSAVE_SECONDS * 1000);
window.addEventListener("beforeunload", saveActiveGame);

window.game = {
	world,
	reset() {
		ui.set({
			screen: "menu",
			selected: null,
			menuSavedAt: null,
		});

		resetSave();
		location.reload();
	},
};

function frame(now) {
	const elapsed = Math.min((now - last) / 1000, 0.5);
	last = now;

	if (ui.get().screen === "game") {
		acc += elapsed;

		while (acc >= STEP) {
			world.tick(STEP);
			updateTutorial(world, STEP);
			acc -= STEP;
		}
	} else {
		acc = 0;
	}

	Renderer.render(world, Camera, {
		hover: Input.hover,
		...ui.get(),
	});

	requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
