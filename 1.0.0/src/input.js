import { TILE } from "./config.js";
import { MACHINE_BY_ID } from "./data/index.js";
import { Source, Splitter, Fuser } from "./core/tiles.js";
import { Renderer } from "./render/renderer.js";
import { ui } from "./state.js";

// Tiles that open a settings menu when selected or placed
const hasMenu = (tile) =>
	tile instanceof Source || tile instanceof Splitter || tile instanceof Fuser;

export const Input = {
	hover: null,

	init(canvas, world, camera) {
		const toTile = (sx, sy) => {
			const p = camera.screenToWorld(sx, sy, Renderer.width, Renderer.height);
			return { x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE) };
		};

		// `kind` is kept for the Source menu. `type` tells App.js which menu to show,
		// and `tile` lets a menu edit the tile directly.
		const openMenu = (tile) => {
			ui.set({ selected: { x: tile.x, y: tile.y, kind: tile.kind, type: tile.defId, tile } });
		};

		const act = (tx, ty) => {
			const { tool, dir, selected } = ui.get();

			// Any click on the world closes the menu first
			if (selected) ui.set({ selected: null });

			if (tool === "select") {
				const t = world.get(tx, ty);
				if (hasMenu(t)) openMenu(t);
				return;
			}

			if (tool === "erase") {
				world.erase(tx, ty);
				return;
			}

			world.build(tool, tx, ty, dir);
      //console.log("build", tool, tx, ty, "->", world.get(tx, ty), ui.get().unlocked);

			// Placing (or clicking) a source or splitter with its own tool opens its menu
			const t = world.get(tx, ty);
			if (hasMenu(t) && t.defId === tool) openMenu(t);
		};

		const canPaint = () => {
			const { tool } = ui.get();
			return tool === "erase" || MACHINE_BY_ID[tool]?.paint;
		};

		let painting = false;
		let panning = false;

		canvas.addEventListener("pointerdown", (e) => {
			if (e.button === 0) {
				painting = true;
				const t = toTile(e.clientX, e.clientY);
				act(t.x, t.y);
			} else if (e.button === 1 || e.button === 2) {
				e.preventDefault();
				panning = true;
			}
		});

		window.addEventListener("pointermove", (e) => {
			if (panning) {
				camera.pan(e.movementX, e.movementY);
				return;
			}
			const t = toTile(e.clientX, e.clientY);
			this.hover = t;
			if (painting && canPaint()) act(t.x, t.y);
		});

		window.addEventListener("pointerup", () => {
			painting = false;
			panning = false;
		});

		canvas.addEventListener("contextmenu", (e) => e.preventDefault());

		canvas.addEventListener(
			"wheel",
			(e) => {
				e.preventDefault();
				const factor = e.deltaY > 0 ? 0.9 : 1.1;
				camera.zoomAt(e.clientX, e.clientY, Renderer.width, Renderer.height, factor);
			},
			{ passive: false },
		);
	},
};
