import { TILE } from "./config.js";
import { MACHINE_BY_ID } from "./data/index.js";
import { Source, Splitter, Fuser, Reactor } from "./core/tiles.js";
import { Renderer } from "./render/renderer.js";
import { ui } from "./state.js";

// Tiles that open a settings menu when selected or placed
const hasMenu = (tile) =>
	tile instanceof Source ||
	tile instanceof Splitter ||
	tile instanceof Fuser ||
	tile instanceof Reactor;

export const Input = {
	hover: null,

	init(canvas, world, camera) {
		const toTile = (sx, sy) => {
			const p = camera.screenToWorld(sx, sy, Renderer.width, Renderer.height);

			return {
				x: Math.floor(p.x / TILE),
				y: Math.floor(p.y / TILE),
			};
		};

		const openMenu = (tile) => {
			ui.set({
				selected: {
					x: tile.x,
					y: tile.y,
					kind: tile.kind,
					type: tile.defId,
					tile,
				},
			});
		};

		const act = (tx, ty) => {
			const { tool, dir, selected } = ui.get();

			if (selected) ui.set({ selected: null });

			if (tool === "select") {
				const tile = world.get(tx, ty);
				if (hasMenu(tile)) openMenu(tile);
				return;
			}

			if (tool === "erase") {
				world.erase(tx, ty);
				return;
			}

			if (tool === "rotate") {
				const tile = world.get(tx, ty);

				if (tile?.rotate()) {
					world.version++;
				}

				return;
			}

			world.build(tool, tx, ty, dir);

			const tile = world.get(tx, ty);
			if (hasMenu(tile) && tile.defId === tool) {
				openMenu(tile);
			}
		};

		const canPaint = () => {
			const { tool } = ui.get();
			return tool === "erase" || MACHINE_BY_ID[tool]?.paint;
		};

		const isBeltTool = (tool) => MACHINE_BY_ID[tool]?.type === "belt";

		// Rotate the existing belt instead of rebuilding it.
		// Belt.rotate() also turns its stored item entry sides.
		const faceBelt = (tile, dir) => {
			if (tile.dir === dir) return;

			const turns = (dir - tile.dir + 4) % 4;
			for (let i = 0; i < turns; i++) {
				tile.rotate();
			}

			world.version++;
		};

		// Place a belt, or reuse an existing matching belt.
		// Other machines are treated as obstacles.
		const ensureBelt = (tool, x, y, dir) => {
			if (!world.inBounds(x, y)) return null;

			const existing = world.get(x, y);

			if (existing) {
				return existing.defId === tool ? existing : null;
			}

			if (!world.build(tool, x, y, dir)) return null;
			return world.get(x, y);
		};

		let painting = false;
		let panning = false;

		let dragTool = null;
		let beltHead = null;
		let lastDragAxis = null;

		// Extend a connected belt path toward the cursor.
		const extendBelts = (target) => {
			if (!beltHead) return;

			while (beltHead.x !== target.x || beltHead.y !== target.y) {
				const dx = target.x - beltHead.x;
				const dy = target.y - beltHead.y;

				let axis;

				if (dx === 0) {
					axis = "y";
				} else if (dy === 0) {
					axis = "x";
				} else if (Math.abs(dx) === Math.abs(dy)) {
					axis = lastDragAxis ?? "x";
				} else {
					axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
				}

				const stepX = axis === "x" ? Math.sign(dx) : 0;
				const stepY = axis === "y" ? Math.sign(dy) : 0;

				const dir =
					stepX > 0 ? 0
					: stepY > 0 ? 1
					: stepX < 0 ? 2
					: 3;

				const nextX = beltHead.x + stepX;
				const nextY = beltHead.y + stepY;

				const current = world.get(beltHead.x, beltHead.y);

				if (!current || current.defId !== dragTool) {
					beltHead = null;
					return;
				}

				const next = ensureBelt(dragTool, nextX, nextY, dir);

				// Stop at an obstacle, grid edge, or insufficient funds.
				// Don't redirect the previous belt into a failed placement.
				if (!next) return;

				faceBelt(current, dir);
				faceBelt(next, dir);

				beltHead = { x: nextX, y: nextY };
				lastDragAxis = axis;

				// Keep the placement preview facing the drag direction.
				if (ui.get().dir !== dir) {
					ui.set({ dir });
				}
			}
		};

		const stopDrag = () => {
			painting = false;
			panning = false;
			dragTool = null;
			beltHead = null;
			lastDragAxis = null;
		};

		canvas.addEventListener("pointerdown", (e) => {
			const tilePos = toTile(e.clientX, e.clientY);
			this.hover = tilePos;

			if (e.button === 0) {
				painting = true;

				const { tool, dir, selected } = ui.get();
				dragTool = tool;
				beltHead = null;
				lastDragAxis = null;

				if (isBeltTool(tool)) {
					if (selected) ui.set({ selected: null });

					const belt = ensureBelt(tool, tilePos.x, tilePos.y, dir);

					if (belt) {
						faceBelt(belt, dir);
						beltHead = tilePos;
					}
				} else {
					act(tilePos.x, tilePos.y);
				}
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

			const tilePos = toTile(e.clientX, e.clientY);
			this.hover = tilePos;

			if (!painting) return;

			// Changing tools ends the current placement stroke.
			if (ui.get().tool !== dragTool) {
				painting = false;
				beltHead = null;
				return;
			}

			// Don't place tiles behind toolbar buttons or menus.
			if (e.target !== canvas) return;

			if (isBeltTool(dragTool)) {
				extendBelts(tilePos);
			} else if (canPaint()) {
				act(tilePos.x, tilePos.y);
			}
		});

		window.addEventListener("pointerup", stopDrag);
		window.addEventListener("pointercancel", stopDrag);
		window.addEventListener("blur", stopDrag);

		canvas.addEventListener("contextmenu", (e) => {
			e.preventDefault();
		});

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
