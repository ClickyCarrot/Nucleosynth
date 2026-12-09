import { TILE, GRID } from "../config.js";
import { ITEMS, MACHINE_BY_ID } from "../data/index.js";
import { DIRS, Belt, Splitter, beltInputs, HUB } from "../core/tiles.js";
import { ITEM_SIZE, ITEM_SCALE } from "../config.js";
import { Input } from "../input.js";
import { settings } from "../settings.js";

// ---------- colour helpers (expect "#rrggbb" colours in items.json) ----------

function rgb(hex) {
	const n = parseInt(hex.slice(1), 16);
	return [n >> 16, (n >> 8) & 255, n & 255];
}

// amt from -1 (black) to 1 (white)
function shade(hex, amt) {
	const target = amt < 0 ? 0 : 255;
	const p = Math.abs(amt);
	const [r, g, b] = rgb(hex).map((c) => Math.round(c + (target - c) * p));
	return `rgb(${r},${g},${b})`;
}

function alpha(hex, a) {
	const [r, g, b] = rgb(hex);
	return `rgba(${r},${g},${b},${a})`;
}

// 0 below a, 1 above b, smooth in between
function smooth(x, a, b) {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
}

// A shaded sphere with an optional letter. Used for belt items and the source core.
// ---------- item looks ----------
// Shape and belt size per item category. `scale` multiplies ITEM_SIZE.
// Particles are circles, elements are diamonds, compounds will be larger octagons.
const LOOK = {
	particle: { shape: "circle" },
	element: { shape: "diamond" },
	compound: { shape: "octagon" },
};

// A diamond reaches further than a circle of the same r, so it is drawn this much bigger
// to look about the same size.
const DIAMOND_K = 1.15;

// Outline of an item shape centred on (x, y). r is the nominal radius.
function itemPath(g, shape, x, y, r) {
	g.beginPath();
	if (shape === "diamond") {
		const d = r * DIAMOND_K;
		g.moveTo(x, y - d);
		g.lineTo(x + d, y);
		g.lineTo(x, y + d);
		g.lineTo(x - d, y);
		g.closePath();
	} else if (shape === "octagon") {
		const R = r / Math.cos(Math.PI / 8); // corner distance, so the flat sides sit at r
		for (let i = 0; i < 8; i++) {
			const a = ((i + 0.5) * Math.PI) / 4;
			const cx = x + Math.cos(a) * R;
			const cy = y + Math.sin(a) * R;
			if (i === 0) g.moveTo(cx, cy);
			else g.lineTo(cx, cy);
		}
		g.closePath();
	} else {
		g.arc(x, y, r, 0, Math.PI * 2);
	}
}

// A shaded item with an optional symbol. The shape comes from the item's category.
// Used for belt items, the Emitter core and the Fuser/Reactor core.
// Particle marks are drawn as strokes instead of text so they can fill the whole circle.
// A shaded item with an optional symbol. The shape comes from the item's category.
// Used for belt items, the Emitter core and the Fuser/Reactor core.
function drawItemShape(g, x, y, r, item, withSymbol) {
	const shape = LOOK[item.category]?.shape ?? "circle";
	const ext = shape === "diamond" ? r * DIAMOND_K : r;

	g.save();

	const grad = g.createRadialGradient(x - ext * 0.35, y - ext * 0.4, ext * 0.1, x, y, ext);
	grad.addColorStop(0, shade(item.color, 0.6));
	grad.addColorStop(0.55, item.color);
	grad.addColorStop(1, shade(item.color, -0.4));

	itemPath(g, shape, x, y, r);
	g.fillStyle = grad;
	g.fill();
	g.lineWidth = Math.max(1, r * 0.12);
	g.lineJoin = "round";
	g.strokeStyle = shade(item.color, -0.65);
	g.stroke();

	if (withSymbol && item.symbol) {
		const markColor = shade(item.color, -0.75);

		if (item.category === "particle") {
			// Particle marks: drawn as strokes, reaching about 80% of the radius so they fill the circle
			const reach = r * 0.78;
			g.strokeStyle = markColor;
			g.lineCap = "butt";
			g.beginPath();

			if (item.symbol === "+") {
				g.lineWidth = r * 0.32;
				g.moveTo(x - reach, y);
				g.lineTo(x + reach, y);
				g.moveTo(x, y - reach);
				g.lineTo(x, y + reach);
			} else if (item.symbol === "−") {
				g.lineWidth = r * 0.32;
				g.moveTo(x - reach, y);
				g.lineTo(x + reach, y);
			} else {
				// "0": a tall oval ring
				g.lineWidth = r * 0.28;
				g.ellipse(x, y, r * 0.44, r * 0.66, 0, 0, Math.PI * 2);
			}

			g.stroke();
		} else {
			// Elements and compounds keep their text symbols (H, He, ...)
			const len = [...item.symbol].length;
			const size =
				r *
				(len <= 1 ? 1.15
				: len === 2 ? 0.95
				: 0.72);
			g.fillStyle = markColor;
			g.font = `bold ${Math.round(size)}px monospace`;
			g.textAlign = "center";
			g.textBaseline = "middle";
			g.fillText(item.symbol, x, y + size * 0.05);
		}
	}

	g.restore();
}

// ---------- arrow lanes ----------
// Every belt-style lane draws its arrows on one shared lattice: an arrow every 24px, sliding
// forward with `offset`. `psi` is how far an arrow has travelled along a straight lane, from
// the tile's entry edge (0) to its exit edge (48). A path function turns psi into a position
// and heading in the tile's local frame (facing +x, tile spans -24..24). That lets curves and
// splits bend the lattice while still lining up with the neighbouring tiles.

// Gold at 60% blended onto the belt surface. Opaque, so overlapping arrows don't get brighter.
const ARROW = "rgb(161,134,67)";

function drawArrow(g, x, y, angle, color) {
	g.save();
	g.translate(x, y);
	g.rotate(angle);
	g.lineWidth = 3;
	g.lineCap = "round";
	g.lineJoin = "round";
	g.strokeStyle = color;
	g.beginPath();
	g.moveTo(-5, -8);
	g.lineTo(3, 0);
	g.lineTo(-5, 8);
	g.stroke();
	g.restore();
}

// Draws every arrow on a lane. Arrows that straddle a tile edge are drawn in full and left to
// the tile's clip, so each tile draws its own half of them.
function laneArrows(g, path, offset, color = ARROW) {
	for (let psi = offset - 24; psi < 56; psi += 24) {
		const p = path(psi);
		drawArrow(g, p.x, p.y, p.a, color);
	}
}

const straightLane = (psi) => ({ x: psi - 24, y: 0, a: 0 });
const inwardLane = (psi) => ({ x: 24 - psi, y: 0, a: Math.PI }); // from a side edge toward the centre

// Belt curve: quarter circle of radius 24 from a side edge to the front edge.
// The lattice is eased so arrows move at full speed at both edges and slow only in the middle.
const CURVE_LEN = 12 * Math.PI;
const CURVE_SLACK = 48 - CURVE_LEN;

function curveLane(psi, right) {
	let s = psi;
	if (psi >= 48) s = psi - CURVE_SLACK;
	else if (psi > 0) {
		const t = psi / 48;
		s = psi - CURVE_SLACK * t * t * (3 - 2 * t);
	}

	let x, y, a;
	if (s <= 0) {
		x = 0;
		y = -24 + s;
		a = Math.PI / 2;
	} else if (s >= CURVE_LEN) {
		x = 24 + s - CURVE_LEN;
		y = 0;
		a = 0;
	} else {
		const phi = s / 24;
		x = 24 - 24 * Math.cos(phi);
		y = -24 + 24 * Math.sin(phi);
		a = Math.PI / 2 - phi;
	}
	return right ? { x, y: -y, a: -a } : { x, y, a };
}

// Splitter side output: straight from the back edge to the hub, then the same bend the items follow
const HUB_PSI = HUB * 48; // distance from the back edge to the hub
const BEND_X = (0.5 - HUB) * 48;
const bendPoint = (t) => ({ x: -BEND_X * (1 - t) ** 2, y: 24 * t * t });

const BEND_STEPS = 32;
const BEND = [{ t: 0, len: 0 }]; // arc length along the bend, for converting distance to t
for (let i = 1; i <= BEND_STEPS; i++) {
	const a = bendPoint((i - 1) / BEND_STEPS);
	const b = bendPoint(i / BEND_STEPS);
	BEND.push({ t: i / BEND_STEPS, len: BEND[i - 1].len + Math.hypot(b.x - a.x, b.y - a.y) });
}
const BEND_LEN = BEND[BEND_STEPS].len;
const SPLIT_LEN = HUB_PSI + BEND_LEN;
const SPLIT_SLACK = 48 - SPLIT_LEN;

function bendT(len) {
	for (let i = 1; i <= BEND_STEPS; i++) {
		if (len <= BEND[i].len) {
			const u = (len - BEND[i - 1].len) / (BEND[i].len - BEND[i - 1].len);
			return BEND[i - 1].t + u / BEND_STEPS;
		}
	}
	return 1;
}

// right = the right-hand output (+y), otherwise the left-hand one (-y)
function splitLane(psi, right) {
	// Up to the hub every lane is identical, so the shared stretch overlaps exactly
	let s = psi;
	if (psi >= 48) s = psi - SPLIT_SLACK;
	else if (psi > HUB_PSI) {
		const u = (psi - HUB_PSI) / (48 - HUB_PSI);
		s = psi - SPLIT_SLACK * u * u * (3 - 2 * u);
	}

	let x, y, a;
	if (s <= HUB_PSI) {
		x = s - 24;
		y = 0;
		a = 0;
	} else if (s >= SPLIT_LEN) {
		x = 0;
		y = 24 + s - SPLIT_LEN;
		a = Math.PI / 2;
	} else {
		const t = bendT(s - HUB_PSI);
		const p = bendPoint(t);
		x = p.x;
		y = p.y;
		a = Math.atan2(48 * t, 2 * BEND_X * (1 - t));
	}
	return right ? { x, y, a } : { x, y: -y, a: -a };
}

// Regular octagon with flat sides facing the four directions. Used for the Fuser chamber.
function octagon(g, r) {
	g.beginPath();
	for (let i = 0; i < 8; i++) {
		const a = ((i + 0.5) * Math.PI) / 4;
		const x = Math.cos(a) * r;
		const y = Math.sin(a) * r;
		if (i === 0) g.moveTo(x, y);
		else g.lineTo(x, y);
	}
	g.closePath();
}

// Same octagon as above, but the path starts at the middle of the top side and runs clockwise.
// Used for the Reactor's progress outline, so a dash pattern starts at the top.
function octagonTrack(g, r) {
	g.beginPath();
	g.moveTo(0, -r * Math.cos(Math.PI / 8));
	for (let i = 6; i < 14; i++) {
		const a = (((i % 8) + 0.5) * Math.PI) / 4;
		g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
	}
	g.closePath();
}

// Diamond (a square turned 45 degrees) centred on the origin. d is the distance from the centre
// to each tip. Starts at the top tip and runs clockwise, which the Fuser's progress outline relies on.
function diamondPath(g, d) {
	g.beginPath();
	g.moveTo(0, -d);
	g.lineTo(d, 0);
	g.lineTo(0, d);
	g.lineTo(-d, 0);
	g.closePath();
}

// Rounds one outer corner of a belt lane by painting the floor over the corner, then re-stroking
// the rail highlight along the new curve. (cx, cy) is the corner, sx and sy point outward from it.
function roundCorner(g, cx, cy, sx, sy, r) {
	const ox = cx - sx * r;
	const oy = cy - sy * r;
	const from = sy > 0 ? Math.PI / 2 : -Math.PI / 2;
	const to = sx > 0 ? 0 : Math.PI;
	const ccw = sx * sy > 0;

	g.beginPath();
	g.moveTo(cx, cy);
	g.lineTo(ox, cy);
	g.arc(ox, oy, r, from, to, ccw);
	g.closePath();
	g.fillStyle = "#1c2028";
	g.fill();

	g.beginPath();
	g.arc(ox, oy, r - 0.5, from, to, ccw);
	g.lineWidth = 1;
	g.strokeStyle = "#6a7590";
	g.stroke();
}

// Hazard-striped bumper block across the lane. (x, w) are its left edge and width in the belt's frame.
function hazardBumper(g, x, w) {
	const top = -17;
	const bottom = 17;

	g.save();

	// Everything is clipped to a small rounded block
	g.beginPath();
	g.roundRect(x, top, w, bottom - top, 2);
	g.clip();

	g.fillStyle = "#1a1e26";
	g.fillRect(x, top, w, bottom - top);

	// Diagonal amber stripes
	g.fillStyle = "#d9a53a";
	for (let k = -40; k < w + 8; k += 8) {
		g.beginPath();
		g.moveTo(x + k, top);
		g.lineTo(x + k + 4, top);
		g.lineTo(x + k + 4 + (bottom - top), bottom);
		g.lineTo(x + k + (bottom - top), bottom);
		g.closePath();
		g.fill();
	}

	g.restore();

	// Dark outline so the block stands out from the lane surface
	g.beginPath();
	g.roundRect(x, top, w, bottom - top, 2);
	g.lineWidth = 1;
	g.strokeStyle = "#0d1016";
	g.stroke();
}

// Adds the outline of a machine's housing to the current path, centred at (cx, cy) in world px.
// Used to hide items sliding in behind the Depot hopper or the Fuser chamber.
// Adds the outline of a machine's housing to the current path, centred at (cx, cy) in world px.
// Used to hide items sliding in behind the Depot hopper, the Fuser diamond or the Reactor octagon.
function housingPath(g, type, cx, cy) {
	if (type === "fuser") {
		const r = 24.5; // diamond tip distance plus its outline
		g.moveTo(cx, cy - r);
		g.lineTo(cx + r, cy);
		g.lineTo(cx, cy + r);
		g.lineTo(cx - r, cy);
		g.closePath();
	} else if (type === "reactor") {
		const r = 20.5; // chamber octagon plus its outline
		for (let i = 0; i < 8; i++) {
			const a = ((i + 0.5) * Math.PI) / 4;
			const x = cx + Math.cos(a) * r;
			const y = cy + Math.sin(a) * r;
			if (i === 0) g.moveTo(x, y);
			else g.lineTo(x, y);
		}
		g.closePath();
	} else {
		const r = 17.5; // hopper plus its gold rim
		g.moveTo(cx + r, cy);
		g.arc(cx, cy, r, 0, Math.PI * 2);
		g.closePath();
	}
}

const NO_INPUTS = { 1: false, 2: false, 3: false };
const ALL_SIDES = [true, true, true, true];
const BAKE = 2; // baked sprites are drawn at 2x resolution so they stay sharp when zoomed in
const BELT_FRAMES = 24; // chevrons repeat every 24px, so 24 frames make a seamless loop

export const Renderer = {
	canvas: null,
	ctx: null,
	dpr: 1,
	width: 0,
	height: 0,
	time: 0,
	sprites: {},
	beltCache: new Map(),
	lastItems: new Map(), // belt items drawn last frame, used to spot ones handed to a machine
	sinks: [], // items sliding in behind a machine
	lastSinkTime: null,

	init(canvas) {
		this.canvas = canvas;
		this.ctx = canvas.getContext("2d");
		this.buildSprites();
		this.resize();
		window.addEventListener("resize", () => this.resize());
	},

	resize() {
		this.dpr = window.devicePixelRatio || 1;
		this.width = window.innerWidth;
		this.height = window.innerHeight;
		this.canvas.width = this.width * this.dpr;
		this.canvas.height = this.height * this.dpr;
		this.canvas.style.width = this.width + "px";
		this.canvas.style.height = this.height + "px";
	},

	// One pre-drawn sprite per item, built from items.json
	// One pre-drawn sprite per item, built from items.json. Each sprite remembers its own
	// size on the belt (worldSize), so particles, elements and compounds can differ.
	buildSprites() {
		for (const [kind, item] of Object.entries(ITEMS)) {
			const c = document.createElement("canvas");
			c.width = c.height = 48;
			drawItemShape(c.getContext("2d"), 24, 24, 19, item, true);
			c.worldSize = ITEM_SIZE * (ITEM_SCALE[item.category] ?? 1);
			this.sprites[kind] = c;
		}
	},

	// Draws one item centred on (x, y) at its own size
	drawItemSprite(kind, x, y) {
		const s = this.sprites[kind];
		this.ctx.drawImage(s, x - s.worldSize / 2, y - s.worldSize / 2, s.worldSize, s.worldSize);
	},

	// view = { hover, tool, dir, selected }
	render(world, camera, view) {
		const now = performance.now() / 1000;
		const dt = Math.min(Math.max(0, now - (this.lastRenderTime ?? now)), 0.1);

		this.lastRenderTime = now;

		if (view.screen === "game") {
			this.time += dt;
		}

		const preferences = settings.get();
		this.particleEffects = preferences.particleEffects;

		const ctx = this.ctx;
		const w = this.width;
		const h = this.height;

		ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		ctx.fillStyle = "#0d1015";
		ctx.fillRect(0, 0, w, h);

		ctx.save();
		camera.apply(ctx, w, h);

		const bounds = {
			left: camera.x - w / 2 / camera.zoom,
			right: camera.x + w / 2 / camera.zoom,
			top: camera.y - h / 2 / camera.zoom,
			bottom: camera.y + h / 2 / camera.zoom,
		};

		ctx.fillStyle = "#14181f";
		ctx.fillRect(0, 0, GRID * TILE, GRID * TILE);

		if (preferences.gridOpacity > 0) {
			ctx.save();
			ctx.globalAlpha *= preferences.gridOpacity;
			this.drawGrid(bounds);
			ctx.restore();
		}

		this.drawTiles(world, camera, bounds);

		if (view.screen === "game") {
			this.drawSelection(view);
			this.drawGhost(view, world);
		}

		ctx.restore();
	},

	drawGrid({ left, right, top, bottom }) {
		const ctx = this.ctx;
		const x0 = Math.max(0, Math.floor(left / TILE));
		const x1 = Math.min(GRID, Math.ceil(right / TILE));
		const y0 = Math.max(0, Math.floor(top / TILE));
		const y1 = Math.min(GRID, Math.ceil(bottom / TILE));

		ctx.strokeStyle = "#2a313d";
		ctx.lineWidth = 1;
		ctx.beginPath();
		for (let x = x0; x <= x1; x++) {
			ctx.moveTo(x * TILE, y0 * TILE);
			ctx.lineTo(x * TILE, y1 * TILE);
		}
		for (let y = y0; y <= y1; y++) {
			ctx.moveTo(x0 * TILE, y * TILE);
			ctx.lineTo(x1 * TILE, y * TILE);
		}
		ctx.stroke();
	},

	// ---------- tile visuals ----------

	// Draws any tile type. `src` is either a real tile or a stand-in object for the ghost.
	// `inputs` is the fed sides for belts, Depots and Fusers, and a true/false "belt in front" for emitters.
	// For belts, `src.capFront` says the tile in front can't take items, so the end gets closed off.
	drawTile(def, px, py, dir, src, labels, inputs) {
		switch (def.type) {
			case "belt":
				return this.drawBeltCached(
					px,
					py,
					dir,
					src.speed ?? 1.5,
					inputs ?? NO_INPUTS,
					!!src.capFront,
				);
			case "source":
				return this.drawSource(px, py, dir, src, labels, !!inputs);
			case "seller":
				return this.drawSeller(px, py, labels, inputs ?? ALL_SIDES);
			case "splitter":
				return this.drawSplitter(px, py, dir, src, labels);
			case "fuser":
				return this.drawFuser(
					def,
					px,
					py,
					dir,
					src,
					labels,
					inputs ?? [false, false, false, false],
				);
			case "reactor":
				return this.drawReactor(
					def,
					px,
					py,
					dir,
					src,
					labels,
					inputs ?? [false, false, false, false],
				);
			default:
				return this.drawFallback(def, px, py, dir);
		}
	},

	// Belts are drawn facing +x and rotated, so one routine covers all four directions.
	// inputs: 1 and 3 are the sides, 2 is the back.
	drawBelt(px, py, dir, offset, inputs, capBack = false, capFront = false) {
		const ctx = this.ctx;
		const h = TILE / 2;

		const right = !!inputs[1];
		const left = !!inputs[3];
		const back = !!inputs[2] || (!right && !left); // a lone belt looks straight
		const lanes = { back, right, left };

		ctx.save();
		ctx.translate(px + h, py + h);
		ctx.rotate((dir * Math.PI) / 2);

		ctx.fillStyle = "#1c2028";
		ctx.fillRect(-h, -h, TILE, TILE);

		// Keep everything inside the tile
		ctx.beginPath();
		ctx.rect(-h, -h, TILE, TILE);
		ctx.clip();

		// Rails first, then the surface, so lanes that merge share a single outline
		this.paintLanes(lanes, 5, "#6a7590"); // rail highlight
		this.paintLanes(lanes, 4, "#485164"); // rail
		this.paintLanes(lanes, 0, "#2b323e"); // surface

		this.drawChevrons(lanes, offset);

		// Close off ends that connect to nothing (drawn after the arrows, so they slide under it)
		this.drawBeltCaps(capBack, capFront);

		ctx.restore();
	},

	// Closes an open end: a steel rail across the tile edge with rounded outer corners,
	// plus a hazard-striped bumper on the lane just inside it. Drawn in the belt's own frame (facing +x).
	drawBeltCaps(capBack, capFront) {
		const ctx = this.ctx;
		for (const [on, s] of [
			[capBack, -1],
			[capFront, 1],
		]) {
			if (!on) continue;

			// Rail across the end: 1px highlight on the tile edge, 4px of rail inside it
			ctx.fillStyle = "#6a7590";
			ctx.fillRect(s > 0 ? 19 : -24, -22, 5, 44);
			ctx.fillStyle = "#485164";
			ctx.fillRect(s > 0 ? 19 : -23, -21, 4, 42);

			roundCorner(ctx, 24 * s, -22, s, -1, 6);
			roundCorner(ctx, 24 * s, 22, s, 1, 6);

			// Bumper block on the lane, 6px deep, sitting against the rail
			hazardBumper(ctx, s > 0 ? 13 : -19, 6);
		}
	},

	// Fills every lane in one colour. `e` grows the lanes outward, which is how the rails are made.
	paintLanes({ back, right, left }, e, color) {
		const ctx = this.ctx;
		ctx.fillStyle = color;
		ctx.strokeStyle = color;
		ctx.lineCap = "butt";

		// Straight lane from the back edge to the front edge
		if (back) ctx.fillRect(-24, -17 - e, 48, 34 + 2 * e);

		// Curved lane from a side edge to the front edge (quarter circle around the corner)
		const arc = (flip) => {
			ctx.save();
			if (flip) ctx.scale(1, -1);
			ctx.beginPath();
			ctx.arc(24, -24, 24, Math.PI / 2, Math.PI);
			ctx.lineWidth = 34 + 2 * e;
			ctx.stroke();
			ctx.restore();
		};
		if (left) arc(false);
		if (right) arc(true);
	},

	// Every lane gets arrows that follow its own path. When side lanes merge into a main lane,
	// their arrows fade out while the main lane's arrows fade in.
	// Every lane draws its arrows all the way to the front edge. Side lanes bend into the main
	// lane and arrive in the same slot as its arrows, so lanes converge without any fading.
	drawChevrons({ back, right, left }, offset) {
		const ctx = this.ctx;
		if (back) laneArrows(ctx, straightLane, offset);
		if (left) laneArrows(ctx, (psi) => curveLane(psi, false), offset);
		if (right) laneArrows(ctx, (psi) => curveLane(psi, true), offset);
	},

	// Source: a machine with a glowing socket showing its material
	// Emitter: a housing at the back of the tile, with a belt-style lane running out of the front
	// so it joins the next belt with the same rails and arrows.
	// Emitter: the original square housing, with a belt-style lane underneath so the front edge
	// joins the next belt with the same rails.
	// Emitter: square housing. The belt-style connector lane is only drawn when `linked` is true,
	// meaning a belt is in front of it.
	drawSource(px, py, dir, src, labels, linked = false) {
		const ctx = this.ctx;
		const h = TILE / 2;
		const kind = src.kind ?? src.params?.kind;
		const item = ITEMS[kind];
		if (!item) return;

		// 0 to 1: how close it is to producing the next particle
		const charge = src.timer !== undefined ? Math.min(1, src.timer * src.rate) : 1;
		const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);

		ctx.save();
		ctx.translate(px + h, py + h);

		// Same floor as belts, so the tile edges match their neighbours
		ctx.fillStyle = "#1c2028";
		ctx.fillRect(-h, -h, TILE, TILE);

		// Keep everything inside the tile
		ctx.beginPath();
		ctx.rect(-h, -h, TILE, TILE);
		ctx.clip();

		// Connector lane under the housing, only when a belt is in front.
		// Rails first, then the surface, same widths as a belt.
		if (linked) {
			ctx.save();
			ctx.rotate((dir * Math.PI) / 2);
			for (const [e, color] of [
				[5, "#6a7590"],
				[4, "#485164"],
				[0, "#2b323e"],
			]) {
				ctx.fillStyle = color;
				ctx.fillRect(0, -17 - e, 24, 34 + 2 * e);
			}
			ctx.restore();
		}

		// Housing (square)
		const body = ctx.createLinearGradient(0, -22, 0, 22);
		body.addColorStop(0, "#3a4254");
		body.addColorStop(1, "#1e232d");
		ctx.beginPath();
		ctx.roundRect(-22, -22, 44, 44, 9);
		ctx.fillStyle = body;
		ctx.fill();
		ctx.lineWidth = 2;
		ctx.strokeStyle = "#5a6580";
		ctx.stroke();

		// Accent border in the material's colour
		ctx.beginPath();
		ctx.roundRect(-17.5, -17.5, 35, 35, 6);
		ctx.lineWidth = 2;
		ctx.strokeStyle = alpha(item.color, 0.5);
		ctx.stroke();

		// Soft pulsing glow
		const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 22);
		glow.addColorStop(0, alpha(item.color, 0.25 + 0.2 * pulse));
		glow.addColorStop(1, alpha(item.color, 0));
		ctx.fillStyle = glow;
		ctx.beginPath();
		ctx.arc(0, 0, 22, 0, Math.PI * 2);
		ctx.fill();

		// Output nozzle with arrow, rotated to face the output direction
		ctx.save();
		ctx.rotate((dir * Math.PI) / 2);
		ctx.beginPath();
		ctx.moveTo(17.5, -9);
		ctx.lineTo(24, -7);
		ctx.lineTo(24, 7);
		ctx.lineTo(17.5, 9);
		ctx.closePath();
		ctx.fillStyle = "#0d1016";
		ctx.fill();
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = "#5a6580";
		ctx.stroke();

		ctx.globalAlpha *= 0.4 + 0.6 * charge;
		ctx.beginPath();
		ctx.moveTo(19, -4.5);
		ctx.lineTo(23, 0);
		ctx.lineTo(19, 4.5);
		ctx.closePath();
		ctx.fillStyle = item.color;
		ctx.fill();
		ctx.restore();

		// Socket, charge ring, and the particle itself (these never rotate)
		ctx.beginPath();
		ctx.arc(0, 0, 16.5, 0, Math.PI * 2);
		ctx.fillStyle = "#0d1016";
		ctx.fill();

		ctx.lineWidth = 3;
		ctx.lineCap = "round";
		ctx.beginPath();
		ctx.arc(0, 0, 14, 0, Math.PI * 2);
		ctx.strokeStyle = "rgba(255,255,255,0.1)";
		ctx.stroke();

		if (charge > 0.02) {
			ctx.beginPath();
			ctx.arc(0, 0, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
			ctx.strokeStyle = item.color;
			ctx.stroke();
		}

		drawItemShape(ctx, 0, 0, 8, item, labels);

		ctx.restore();
	},

	// Seller: green housing, gold coin, arrows pointing in from every side
	// Seller: belt-style lanes drain into a big gold-rimmed hopper. The only gold tile on the map.
	// Seller: belt-style lanes drain into a big gold-rimmed hopper. The only gold tile on the map.
	// Which of the seller's four sides (indexed like DIRS) have a tile feeding into it
	sellerInputs(world, x, y) {
		const result = [false, false, false, false];
		for (let i = 0; i < 4; i++) {
			const n = world.get(x + DIRS[i].x, y + DIRS[i].y);
			if (!n) continue;
			const type = MACHINE_BY_ID[n.defId]?.type;
			const facing = (i + 2) % 4; // the direction the neighbour must output toward
			if (type === "belt" || type === "source" || type === "fuser" || type === "reactor") {
				result[i] = n.dir === facing;
			} else if (type === "splitter") {
				// Output index: 0 front, 1 right, 2 left (the back, offset 2, is its input)
				const o = [0, 1, undefined, 2][(facing - n.dir + 4) % 4];
				result[i] = o !== undefined && n.weights[o] !== 0;
			}
		}
		return result;
	},
	// True when the tile in front of the emitter is a belt that can take its output.
	// A belt facing straight back at the emitter doesn't count, since it can't accept from it.
	emitterLinked(world, x, y, dir) {
		const n = world.get(x + DIRS[dir].x, y + DIRS[dir].y);
		if (!n) return false;
		if (MACHINE_BY_ID[n.defId]?.type !== "belt") return false;
		return n.dir !== (dir + 2) % 4;
	},

	drawTransfers(world) {
		const ctx = this.ctx;

		for (const event of world.transfers) {
			const t = Math.min(event.age / event.duration, 1);

			const fromX = event.fromX * TILE + TILE / 2;
			const fromY = event.fromY * TILE + TILE / 2;
			const toX = event.toX * TILE + TILE / 2;
			const toY = event.toY * TILE + TILE / 2;

			const x = fromX + (toX - fromX) * t;
			const y = fromY + (toY - fromY) * t;

			const fromTile = world.get(event.fromX, event.fromY);
			const toTile = world.get(event.toX, event.toY);
			if (!fromTile || !toTile) continue;

			const fromType = MACHINE_BY_ID[fromTile.defId]?.type;
			const toType = MACHINE_BY_ID[toTile.defId]?.type;

			ctx.save();

			// Keep the moving item on the item layer, but hide it beneath both machine housings.
			ctx.beginPath();
			ctx.rect(x - 20, y - 20, 40, 40);
			housingPath(ctx, fromType, fromX, fromY);
			housingPath(ctx, toType, toX, toY);
			ctx.clip("evenodd");

			this.drawItemSprite(event.kind, x, y);
			ctx.restore();
		}
	},

	// True when the tile in front of a belt can take its items. If not, the belt's front end is capped.
	// Add new machine types here as they get inputs (the Reactor, for example).
	beltAccepts(world, x, y, dir) {
		const n = world.get(x + DIRS[dir].x, y + DIRS[dir].y);
		if (!n) return false;
		const back = (dir + 2) % 4; // the direction pointing back at our belt
		switch (MACHINE_BY_ID[n.defId]?.type) {
			case "belt":
			case "fuser":
			case "reactor":
				return n.dir !== back; // can't take items through its own front
			case "seller":
				return true;
			case "splitter":
				return n.dir === dir; // only takes items through its back
			default:
				return false;
		}
	},

	// Seller: belt-style lanes drain into a big gold-rimmed hopper. The only gold tile on the map.
	// fed[i] says whether side i (indexed like DIRS) has an input; unfed sides draw no chevrons.
	drawSeller(px, py, labels, fed = ALL_SIDES) {
		const ctx = this.ctx;
		const h = TILE / 2;
		// Same phase as belts (default belt speed), so arrows line up across tile edges
		const offset = Math.floor(this.time * 1.5 * TILE) % BELT_FRAMES;
		const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);

		ctx.save();
		ctx.translate(px + h, py + h);

		// Same floor colour as belts, so the tile edges match their neighbours
		ctx.fillStyle = "#1c2028";
		ctx.fillRect(-h, -h, TILE, TILE);

		// Keep everything inside the tile
		ctx.beginPath();
		ctx.rect(-h, -h, TILE, TILE);
		ctx.clip();

		// Warm floor tint that fades to nothing at the tile edge
		const floor = ctx.createRadialGradient(0, 0, 0, 0, 0, 24);
		floor.addColorStop(0, "rgba(70,52,20,0.95)");
		floor.addColorStop(1, "rgba(70,52,20,0)");
		ctx.fillStyle = floor;
		ctx.fillRect(-h, -h, TILE, TILE);

		// Lanes in from every side. Steel rails keep the connection to neighbouring belts seamless.
		this.paintSplitterLanes(5, "#6a7590"); // rail highlight
		this.paintSplitterLanes(4, "#485164"); // rail
		this.paintSplitterLanes(0, "#2b323e"); // surface

		// Pulsing gold glow over the lanes, fading to zero exactly at the tile edge (radius 24)
		const a = 0.3 + 0.2 * pulse;
		const wash = ctx.createRadialGradient(0, 0, 6, 0, 0, 24);
		wash.addColorStop(0, `rgba(242,193,78,${a})`);
		wash.addColorStop(0.5, `rgba(242,193,78,${a})`);
		wash.addColorStop(1, "rgba(242,193,78,0)");
		ctx.fillStyle = wash;
		ctx.fillRect(-h, -h, TILE, TILE);

		// Gold rivets in the four corners
		for (const [sx, sy] of [
			[1, 1],
			[1, -1],
			[-1, 1],
			[-1, -1],
		]) {
			ctx.beginPath();
			ctx.arc(sx * 20.5, sy * 20.5, 2, 0, Math.PI * 2);
			ctx.fillStyle = "#f2c14e";
			ctx.fill();
			ctx.lineWidth = 1;
			ctx.strokeStyle = "#8a6414";
			ctx.stroke();
		}

		// Arrows travel inward at full strength and slide under the hopper (drawn after them).
		// Sides with no input get no arrows.
		for (let i = 0; i < 4; i++) {
			if (!fed[i]) continue;
			ctx.save();
			ctx.rotate((i * Math.PI) / 2);
			ctx.beginPath();
			ctx.rect(0, -24, 24, 48);
			ctx.clip();
			laneArrows(ctx, inwardLane, offset, "rgba(255,205,90,0.85)");
			ctx.restore();
		}

		// Hopper: dark steel body with a bright gold bevelled rim
		const body = ctx.createLinearGradient(0, -17, 0, 17);
		body.addColorStop(0, "#4a4332");
		body.addColorStop(1, "#1e1a12");
		ctx.beginPath();
		ctx.arc(0, 0, 17, 0, Math.PI * 2);
		ctx.fillStyle = body;
		ctx.fill();

		const rim = ctx.createLinearGradient(-12, -14, 12, 14);
		rim.addColorStop(0, "#fff0b0");
		rim.addColorStop(0.5, "#f2c14e");
		rim.addColorStop(1, "#a8761a");
		ctx.beginPath();
		ctx.arc(0, 0, 16, 0, Math.PI * 2);
		ctx.lineWidth = 3;
		ctx.strokeStyle = rim;
		ctx.stroke();

		// Dark well with a pulsing gold glow
		ctx.beginPath();
		ctx.arc(0, 0, 13, 0, Math.PI * 2);
		ctx.fillStyle = "#0d0b07";
		ctx.fill();

		const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 13);
		glow.addColorStop(0, `rgba(242,193,78,${0.35 + 0.25 * pulse})`);
		glow.addColorStop(1, "rgba(242,193,78,0)");
		ctx.fillStyle = glow;
		ctx.beginPath();
		ctx.arc(0, 0, 13, 0, Math.PI * 2);
		ctx.fill();

		// Slowly turning intake ring
		ctx.save();
		ctx.setLineDash([4, 5]);
		ctx.lineDashOffset = -this.time * 8;
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = "rgba(255,225,140,0.7)";
		ctx.beginPath();
		ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
		ctx.stroke();
		ctx.restore();

		// Coin
		const coin = ctx.createRadialGradient(-3, -3.5, 1, 0, 0, 9);
		coin.addColorStop(0, "#fff0b0");
		coin.addColorStop(0.6, "#f2c14e");
		coin.addColorStop(1, "#c98f1e");
		ctx.beginPath();
		ctx.arc(0, 0, 9, 0, Math.PI * 2);
		ctx.fillStyle = coin;
		ctx.fill();
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = "#8a6414";
		ctx.stroke();

		if (labels) {
			ctx.fillStyle = "#6b4a0c";
			ctx.font = "bold 12px monospace";
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillText("$", 0, 0.5);
		}

		ctx.restore();
	},
	// Splitter: housing, three lanes meeting at a hub, and a weight badge on each output
	// Fills the splitter's plus-shaped lane network in one colour. `e` grows it outward,
	// which is how the rails are made (same widths as a belt: 34px lane, 4-5px rails).
	paintSplitterLanes(e, color) {
		const ctx = this.ctx;
		const w = 17 + e;
		ctx.fillStyle = color;

		ctx.fillRect(-26, -w, 52, 2 * w); // back to front
		ctx.fillRect(-w, -26, 2 * w, 52); // side to side

		// Round the four inside corners with quarter circles centred on the tile corners,
		// the same geometry as the curves on a belt
		const r = 7 - e;
		for (const [sx, sy] of [
			[1, 1],
			[1, -1],
			[-1, 1],
			[-1, -1],
		]) {
			ctx.save();
			ctx.scale(sx, sy);
			ctx.beginPath();
			ctx.moveTo(w, w);
			ctx.lineTo(24, w);
			ctx.arc(24, 24, r, -Math.PI / 2, -Math.PI, true);
			ctx.closePath();
			ctx.fill();
			ctx.restore();
		}
	},

	// Splitter: a belt-style junction with a lane to every side and a weight badge on each output
	// Splitter: a belt-style junction with a lane to every side and a weight badge on each output.
	// An output with weight 0 is closed off with the same hazard bumper as an unconnected belt end.
	drawSplitter(px, py, dir, src, labels) {
		const ctx = this.ctx;
		const h = TILE / 2;
		const weights = src.weights ?? [1, 1, 1];
		const speed = src.speed ?? 1.5;
		// Same phase as belts, so arrows line up across tile edges
		const offset = Math.floor(this.time * speed * TILE) % BELT_FRAMES;

		ctx.save();
		ctx.translate(px + h, py + h);

		// Lanes are drawn facing +x: back on the left, front on the right.
		// +y is the right-hand output and -y is the left-hand one.
		ctx.save();
		ctx.rotate((dir * Math.PI) / 2);

		ctx.fillStyle = "#1c2028";
		ctx.fillRect(-h, -h, TILE, TILE);

		// Keep everything inside the tile
		ctx.beginPath();
		ctx.rect(-h, -h, TILE, TILE);
		ctx.clip();

		// Rails first, then the surface, so the lanes share a single outline
		this.paintSplitterLanes(5, "#6a7590"); // rail highlight
		this.paintSplitterLanes(4, "#485164"); // rail
		this.paintSplitterLanes(0, "#2b323e"); // surface

		// Arrows run from the back edge to the hub as one lane, then split along the same
		// curves the items follow. Switched-off outputs get no arrows.
		const live = [0, 1, 2].map((o) => weights[o] !== 0);
		if (live[0]) laneArrows(ctx, straightLane, offset);
		if (live[1]) laneArrows(ctx, (psi) => splitLane(psi, true), offset);
		if (live[2]) laneArrows(ctx, (psi) => splitLane(psi, false), offset);

		if (!live.some(Boolean)) {
			// Every output is off: the arrows stop at the hub
			ctx.save();
			ctx.beginPath();
			ctx.rect(-24, -24, HUB_PSI, 48);
			ctx.clip();
			laneArrows(ctx, straightLane, offset);
			ctx.restore();
		}

		// An output with weight 0 is switched off: close its end with the hazard bumper.
		// Each arm is rotated so its end faces +x, which is what drawBeltCaps expects.
		// Drawn after the arrows, so they slide under it.
		const ARM_ANGLE = [0, Math.PI / 2, -Math.PI / 2]; // front, right, left
		for (let o = 0; o < 3; o++) {
			if (weights[o] !== 0) continue;
			ctx.save();
			ctx.rotate(ARM_ANGLE[o]);
			this.drawBeltCaps(false, true);
			ctx.restore();
		}

		ctx.restore(); // back to unrotated

		// Weight badges, never rotated so the digits stay readable
		if (labels && src.weights) {
			const REL = [0, 1, 3]; // front, right, left
			ctx.font = "bold 11px monospace";
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.lineWidth = 1;
			for (let o = 0; o < 3; o++) {
				const d = DIRS[(dir + REL[o]) % 4];
				const w = weights[o];
				const bx = d.x * 16;
				const by = d.y * 16;

				ctx.beginPath();
				ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
				ctx.fillStyle = w === 0 ? "#5a2626" : "#12161c";
				ctx.fill();
				ctx.strokeStyle = w === 0 ? "#8a3a3a" : "#485164";
				ctx.stroke();

				ctx.fillStyle = w === 0 ? "#ff9d9d" : "#f2c14e";
				ctx.fillText(String(w), bx, by + 0.5);
			}
		}

		ctx.restore();
	},
	// Fuser: belt-style junction around a reactor chamber showing the element being made.
	// fed[i] says whether side i (indexed like DIRS) has an input; unfed sides draw no chevrons.
	// Fuser: belt-style junction around an octagonal steel chamber showing the element being made.
	// fed[i] says whether side i (indexed like DIRS) has an input; unfed sides draw no chevrons.
	// Fuser: belt-style junction around a diamond chamber showing the element being made.
	// fed[i] says whether side i (indexed like DIRS) has an input; unfed sides draw no chevrons.
	// The progress outline traces the inner edge of the diamond, starting at the top tip.
	drawFuser(def, px, py, dir, src, labels, fed) {
		const ctx = this.ctx;
		const h = TILE / 2;
		const item = ITEMS[src.recipe ?? def.params?.recipe]; // the ghost has no recipe of its own
		const color = item?.color ?? "#8fa3c0";
		const progress = src.progress ?? 0; // 0 to 1, from the Fuser's craft timer
		const done = !!src.output; // a finished atom is waiting to leave
		const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
		const offset = Math.floor(this.time * 1.5 * TILE) % BELT_FRAMES; // same phase as belts

		ctx.save();
		ctx.translate(px + h, py + h);

		ctx.fillStyle = "#1c2028";
		ctx.fillRect(-h, -h, TILE, TILE);

		// Keep everything inside the tile
		ctx.beginPath();
		ctx.rect(-h, -h, TILE, TILE);
		ctx.clip();

		// Lanes to every side, with the same rails as belts
		this.paintSplitterLanes(5, "#6a7590");
		this.paintSplitterLanes(4, "#485164");
		this.paintSplitterLanes(0, "#2b323e");

		// Tint in the element's colour, fading to nothing at the tile edge
		const wash = ctx.createRadialGradient(0, 0, 6, 0, 0, 24);
		wash.addColorStop(0, alpha(color, 0.22 + 0.1 * pulse));
		wash.addColorStop(0.5, alpha(color, 0.22 + 0.1 * pulse));
		wash.addColorStop(1, alpha(color, 0));
		ctx.fillStyle = wash;
		ctx.fillRect(-h, -h, TILE, TILE);

		// Steel bolts in the corners
		for (const [sx, sy] of [
			[1, 1],
			[1, -1],
			[-1, 1],
			[-1, -1],
		]) {
			ctx.beginPath();
			ctx.arc(sx * 20.5, sy * 20.5, 2, 0, Math.PI * 2);
			ctx.fillStyle = "#7d88b0";
			ctx.fill();
		}

		// Inputs: arrows slide in toward the chamber, only on sides that are fed
		for (let i = 0; i < 4; i++) {
			if (i === dir || !fed[i]) continue;
			ctx.save();
			ctx.rotate((i * Math.PI) / 2);
			ctx.beginPath();
			ctx.rect(0, -24, 24, 48); // this side's half only
			ctx.clip();
			laneArrows(ctx, inwardLane, offset);
			ctx.restore();
		}

		// Output: the same lattice as belts, sliding out of the front
		ctx.save();
		ctx.rotate((dir * Math.PI) / 2);
		ctx.beginPath();
		ctx.rect(0, -24, 24, 48);
		ctx.clip();
		laneArrows(ctx, straightLane, offset);
		ctx.restore();

		// Chamber (drawn after the arrows, so they disappear under it).
		// The four tips point at the four tile edges, so belts run straight into them.
		ctx.save();
		ctx.lineJoin = "round";
		diamondPath(ctx, 22.5);
		ctx.fillStyle = "#1a1e2a";
		ctx.fill();
		ctx.lineWidth = 3;
		ctx.strokeStyle = done ? alpha(color, 0.6 + 0.4 * pulse) : "#7d88b0";
		ctx.stroke();

		// Dark floor
		const D = 17.5;
		diamondPath(ctx, D);
		ctx.fillStyle = "#0d1016";
		ctx.fill();

		// Progress outline along the floor's edge: a faint track, then the coloured part on top
		diamondPath(ctx, D);
		ctx.lineWidth = 2.5;
		ctx.strokeStyle = "rgba(255,255,255,0.1)";
		ctx.stroke();

		if (done || progress > 0.02) {
			const perimeter = 4 * D * Math.SQRT2;
			diamondPath(ctx, D);
			if (!done) ctx.setLineDash([perimeter * progress, perimeter]);
			ctx.strokeStyle = done ? alpha(color, 0.6 + 0.4 * pulse) : color;
			ctx.stroke();
		}
		ctx.restore();

		// Output nozzle with arrow, same style as the Emitter. It starts exactly where the
		// diamond's sides reach 6.5px from the axis, so it grows out of the front tip.
		ctx.save();
		ctx.rotate((dir * Math.PI) / 2);

		ctx.beginPath();
		ctx.moveTo(16, -6.5);
		ctx.lineTo(24, -5);
		ctx.lineTo(24, 5);
		ctx.lineTo(16, 6.5);
		ctx.closePath();
		ctx.fillStyle = "#0d1016";
		ctx.fill();

		// Outline on the two long sides only, so the nozzle blends into the diamond
		ctx.beginPath();
		ctx.moveTo(16, -6.5);
		ctx.lineTo(24, -5);
		ctx.moveTo(16, 6.5);
		ctx.lineTo(24, 5);
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = "#5a6580";
		ctx.stroke();

		// The arrow brightens as the atom is fused, and is fully lit once it's ready to leave
		ctx.globalAlpha *= 0.4 + 0.6 * (done ? 1 : progress);
		ctx.beginPath();
		ctx.moveTo(17.5, -4.5);
		ctx.lineTo(22.5, 0);
		ctx.lineTo(17.5, 4.5);
		ctx.closePath();
		ctx.fillStyle = color;
		ctx.fill();
		ctx.restore();

		// Three sparks orbit the core. While fusing they keep accelerating until they hit MAX_SPEED,
		// and when idle they wind back down to IDLE_SPEED. The angle is accumulated each frame,
		// so changing speed never makes the sparks jump.
		const IDLE_SPEED = 1.2; // radians per second
		const MAX_SPEED = 14; // top speed while fusing
		const ACCEL = 10; // radians per second, per second. Higher = reaches max sooner
		const DECEL = 7; // slower than ACCEL, so the gap between back-to-back crafts barely dips
		const fusing = progress > 0.02;

		if (src.orbitSpeed === undefined) {
			src.orbitSpeed = IDLE_SPEED;
			src.orbitAngle = 0;
			src.orbitTime = this.time;
		}
		const dt = Math.min(this.time - src.orbitTime, 0.1); // clamp so a hidden tile doesn't jump on return
		src.orbitTime = this.time;

		if (fusing) {
			src.orbitSpeed = Math.min(MAX_SPEED, src.orbitSpeed + ACCEL * dt);
		} else {
			src.orbitSpeed = Math.max(IDLE_SPEED, src.orbitSpeed - DECEL * dt);
		}
		src.orbitAngle += src.orbitSpeed * dt;

		if (this.particleEffects !== false) {
			ctx.fillStyle = color;

			for (let i = 0; i < 3; i++) {
				const a = src.orbitAngle + (i * Math.PI * 2) / 3;

				ctx.beginPath();
				ctx.arc(Math.cos(a) * 9.2, Math.sin(a) * 9.2, 1.4, 0, Math.PI * 2);
				ctx.fill();
			}
		}

		// The element itself (a diamond), always at full strength
		if (item) drawItemShape(ctx, 0, 0, 7.4, item, labels);

		ctx.restore();
	},

	// Reactor: the original octagon chamber design, moved over from the Fuser.
	// Not used by any machine yet. It is wired into drawTile and housingPath already.
	drawReactor(def, px, py, dir, src, labels, fed) {
		const ctx = this.ctx;
		const h = TILE / 2;
		const item = ITEMS[src.recipe ?? def.params?.recipe]; // the ghost has no recipe of its own
		const color = item?.color ?? "#8fa3c0";
		const progress = src.progress ?? 0;
		const done = !!src.output;
		const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
		const offset = Math.floor(this.time * 1.5 * TILE) % BELT_FRAMES;

		ctx.save();
		ctx.translate(px + h, py + h);

		ctx.fillStyle = "#1c2028";
		ctx.fillRect(-h, -h, TILE, TILE);

		ctx.beginPath();
		ctx.rect(-h, -h, TILE, TILE);
		ctx.clip();

		this.paintSplitterLanes(5, "#6a7590");
		this.paintSplitterLanes(4, "#485164");
		this.paintSplitterLanes(0, "#2b323e");

		const wash = ctx.createRadialGradient(0, 0, 6, 0, 0, 24);
		wash.addColorStop(0, alpha(color, 0.22 + 0.1 * pulse));
		wash.addColorStop(0.5, alpha(color, 0.22 + 0.1 * pulse));
		wash.addColorStop(1, alpha(color, 0));
		ctx.fillStyle = wash;
		ctx.fillRect(-h, -h, TILE, TILE);

		for (const [sx, sy] of [
			[1, 1],
			[1, -1],
			[-1, 1],
			[-1, -1],
		]) {
			ctx.beginPath();
			ctx.arc(sx * 20.5, sy * 20.5, 2, 0, Math.PI * 2);
			ctx.fillStyle = "#7d88b0";
			ctx.fill();
		}

		for (let i = 0; i < 4; i++) {
			if (i === dir || !fed[i]) continue;
			ctx.save();
			ctx.rotate((i * Math.PI) / 2);
			ctx.beginPath();
			ctx.rect(0, -24, 24, 48);
			ctx.clip();
			laneArrows(ctx, inwardLane, offset);
			ctx.restore();
		}

		ctx.save();
		ctx.rotate((dir * Math.PI) / 2);
		ctx.beginPath();
		ctx.rect(0, -24, 24, 48);
		ctx.clip();
		laneArrows(ctx, straightLane, offset);
		ctx.restore();

		// Octagonal steel chamber
		octagon(ctx, 19);
		ctx.fillStyle = "#1a1e2a";
		ctx.fill();
		ctx.lineWidth = 3;
		ctx.strokeStyle = done ? alpha(color, 0.6 + 0.4 * pulse) : "#7d88b0";
		ctx.stroke();

		octagon(ctx, 14.5);
		ctx.fillStyle = "#0d1016";
		ctx.fill();
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = alpha(color, 0.5);
		ctx.stroke();

		// Output nozzle with arrow
		ctx.save();
		ctx.rotate((dir * Math.PI) / 2);
		ctx.beginPath();
		ctx.moveTo(17.5, -9);
		ctx.lineTo(24, -7);
		ctx.lineTo(24, 7);
		ctx.lineTo(17.5, 9);
		ctx.closePath();
		ctx.fillStyle = "#0d1016";
		ctx.fill();
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = "#5a6580";
		ctx.stroke();

		ctx.globalAlpha *= 0.4 + 0.6 * (done ? 1 : progress);
		ctx.beginPath();
		ctx.moveTo(19, -4.5);
		ctx.lineTo(23, 0);
		ctx.lineTo(19, 4.5);
		ctx.closePath();
		ctx.fillStyle = color;
		ctx.fill();
		ctx.restore();

		// Progress outline along the chamber's inner edge: a faint track, then the coloured part
		// on top. It starts at the middle of the top side and runs clockwise.
		const TRACK_R = 13; // corner distance of the octagon the outline follows
		ctx.save();
		ctx.lineWidth = 2.5;
		ctx.lineJoin = "round";
		ctx.lineCap = "butt";
		octagonTrack(ctx, TRACK_R);
		ctx.strokeStyle = "rgba(255,255,255,0.1)";
		ctx.stroke();

		if (done || progress > 0.02) {
			const perimeter = 8 * 2 * TRACK_R * Math.sin(Math.PI / 8);
			octagonTrack(ctx, TRACK_R);
			if (!done) ctx.setLineDash([perimeter * progress, perimeter]);
			ctx.strokeStyle = done ? alpha(color, 0.6 + 0.4 * pulse) : color;
			ctx.stroke();
		}
		ctx.restore();

		// Sparks
		const IDLE_SPEED = 1.2;
		const MAX_SPEED = 14;
		const ACCEL = 10;
		const DECEL = 7;
		const fusing = progress > 0.02;

		if (src.orbitSpeed === undefined) {
			src.orbitSpeed = IDLE_SPEED;
			src.orbitAngle = 0;
			src.orbitTime = this.time;
		}
		const dt = Math.min(this.time - src.orbitTime, 0.1);
		src.orbitTime = this.time;

		if (fusing) {
			src.orbitSpeed = Math.min(MAX_SPEED, src.orbitSpeed + ACCEL * dt);
		} else {
			src.orbitSpeed = Math.max(IDLE_SPEED, src.orbitSpeed - DECEL * dt);
		}
		src.orbitAngle += src.orbitSpeed * dt;

		if (this.particleEffects !== false) {
			ctx.fillStyle = color;

			for (let i = 0; i < 3; i++) {
				const a = src.orbitAngle + (i * Math.PI * 2) / 3;

				ctx.beginPath();
				ctx.arc(Math.cos(a) * 9.5, Math.sin(a) * 9.5, 1.4, 0, Math.PI * 2);
				ctx.fill();
			}
		}

		if (item) drawItemShape(ctx, 0, 0, 7, item, labels);

		ctx.restore();
	},

	// Used for any future tile type that doesn't have custom art yet
	drawFallback(def, px, py, dir) {
		const ctx = this.ctx;
		ctx.fillStyle = def.color ?? "#555";
		ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
		const d = DIRS[dir];
		const cx = px + TILE / 2,
			cy = py + TILE / 2;
		ctx.strokeStyle = "rgba(255,255,255,0.5)";
		ctx.lineWidth = 3;
		ctx.beginPath();
		ctx.moveTo(cx - d.x * 10, cy - d.y * 10);
		ctx.lineTo(cx + d.x * 10, cy + d.y * 10);
		ctx.stroke();
	},

	// Compares last frame's belt items with this frame's. An item that vanished from a visible tile
	// while sitting at an edge, with a Depot or Fuser on the other side, was handed to that machine,
	// so it gets a sinking copy that carries on moving in.
	spawnSinks(world, seen, visibleTiles) {
		for (const [it, e] of this.lastItems) {
			if (seen.has(it) || !visibleTiles.has(e.tile)) continue;
			if (Math.max(Math.abs(e.px), Math.abs(e.py)) < 0.3) continue; // wasn't near an edge

			// Which edge it was leaving through (DIRS order: right, down, left, up)
			const idx =
				Math.abs(e.px) > Math.abs(e.py) ?
					e.px > 0 ?
						0
					:	2
				: e.py > 0 ? 1
				: 3;
			const n = world.get(e.tile.x + DIRS[idx].x, e.tile.y + DIRS[idx].y);
			const type = n && MACHINE_BY_ID[n.defId]?.type;
			if (type !== "seller" && type !== "fuser" && type !== "reactor") continue;
			this.sinks.push({
				kind: e.kind,
				type,
				x: e.x,
				y: e.y,
				tx: n.x * TILE + TILE / 2,
				ty: n.y * TILE + TILE / 2,
			});
		}
	},

	// Moves and draws the sinking items. The clip is "everything except the machine's housing",
	// so each item slides in behind the housing and is hidden once it's underneath.
	// Moves and draws the sinking items. The clip is "everything except the machine's housing",
	// so each item slides in behind the housing and is hidden once it's underneath.
	drawSinks() {
		const SINK_SPEED = 1.5 * TILE; // px per second, same as the default belt speed
		const ctx = this.ctx;
		const dt = Math.min(this.time - (this.lastSinkTime ?? this.time), 0.1);
		this.lastSinkTime = this.time;

		this.sinks = this.sinks.filter((s) => {
			const dx = s.tx - s.x;
			const dy = s.ty - s.y;
			const dist = Math.hypot(dx, dy);
			const step = SINK_SPEED * dt;
			if (dist <= step) return false; // reached the middle, fully hidden by now
			s.x += (dx / dist) * step;
			s.y += (dy / dist) * step;

			ctx.save();
			ctx.beginPath();
			ctx.rect(s.x - 20, s.y - 20, 40, 40);
			housingPath(ctx, s.type, s.tx, s.ty);
			ctx.clip("evenodd");
			this.drawItemSprite(s.kind, s.x, s.y);
			ctx.restore();
			return true;
		});
	},

	drawTiles(world, camera, { left, right, top, bottom }) {
		const ctx = this.ctx;
		const labels = camera.zoom > 0.6;
		const visible = [];

		// Pass 1: the tiles themselves
		for (const t of world.tiles.values()) {
			const px = t.x * TILE,
				py = t.y * TILE;
			if (px + TILE < left || px > right || py + TILE < top || py > bottom) continue;
			visible.push(t);

			const type = MACHINE_BY_ID[t.defId].type;
			let inputs = null;
			if (t instanceof Belt) {
				// Only recompute when the layout has actually changed
				if (t.shapeVersion !== world.version) {
					t.shape = t.inputs(world);
					t.capFront = !this.beltAccepts(world, t.x, t.y, t.dir);
					t.shapeVersion = world.version;
				}
				inputs = t.shape;
			} else if (type === "seller" || type === "fuser" || type === "reactor") {
				inputs = this.sellerInputs(world, t.x, t.y);
			} else if (type === "source") {
				inputs = this.emitterLinked(world, t.x, t.y, t.dir);
			}
			this.drawTile(MACHINE_BY_ID[t.defId], px, py, t.dir, t, labels, inputs);
		}

		// Pass 2: belt items on top, so they're never cut off at tile edges
		const seen = new Map();
		for (const t of visible) {
			if (!(t instanceof Belt || t instanceof Splitter)) continue;
			const cx = t.x * TILE + TILE / 2;
			const cy = t.y * TILE + TILE / 2;
			for (const it of t.items) {
				const p = t.itemPoint(it);
				const x = cx + p.x * TILE;
				const y = cy + p.y * TILE;
				this.drawItemSprite(it.kind, x, y);
				seen.set(it, { tile: t, kind: it.kind, x, y, px: p.x, py: p.y });
			}
		}

		// Pass 3: items that just went into a machine keep sliding in, hidden behind its housing
		this.spawnSinks(world, seen, new Set(visible));
		this.lastItems = seen;
		this.drawSinks();
		this.drawTransfers(world);
	},

	// Outline around the source whose menu is open
	drawSelection(view) {
		const target = view.tool === "rotate" ? Input.hover : view.selected;
		if (!target) return;

		const ctx = this.ctx;
		ctx.strokeStyle = "#4fc3f7";
		ctx.lineWidth = 3;
		ctx.beginPath();
		ctx.roundRect(target.x * TILE + 1, target.y * TILE + 1, TILE - 2, TILE - 2, 10);
		ctx.stroke();
	},

	// Shows the real tile, semi-transparent, so you see exactly what you're placing
	// Shows the real tile, semi-transparent, so you see exactly what you're placing
	// Shows the real tile, semi-transparent, so you see exactly what you're placing
	drawGhost(view, world) {
		if (!view.hover) return;
		const ctx = this.ctx;
		const px = view.hover.x * TILE,
			py = view.hover.y * TILE;

		if (view.tool === "select") {
			ctx.strokeStyle = "rgba(255,255,255,0.6)";
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.roundRect(px + 2, py + 2, TILE - 4, TILE - 4, 8);
			ctx.stroke();
			return;
		}

		if (view.tool === "erase") {
			ctx.fillStyle = "rgba(255,80,80,0.3)";
			ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
			return;
		}

		const def = MACHINE_BY_ID[view.tool];
		if (!def) return;

		// The preview takes the shape it would have once placed
		let inputs = null;
		const stand = { kind: def.params?.kind };
		if (def.type === "belt") {
			inputs = beltInputs(world, view.hover.x, view.hover.y, view.dir);
			stand.capFront = !this.beltAccepts(world, view.hover.x, view.hover.y, view.dir);
		} else if (def.type === "seller" || def.type === "fuser" || def.type === "reactor") {
			inputs = this.sellerInputs(world, view.hover.x, view.hover.y);
		} else if (def.type === "source") {
			inputs = this.emitterLinked(world, view.hover.x, view.hover.y, view.dir);
		}

		ctx.save();
		ctx.globalAlpha = 0.6;
		this.drawTile(def, px, py, view.dir, stand, true, inputs);
		ctx.restore();

		ctx.strokeStyle = "rgba(255,255,255,0.7)";
		ctx.lineWidth = 2;
		ctx.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
	},
	// Draws a belt look once into its own tiny canvas, then reuses it forever
	// Draws a belt look once into its own tiny canvas, then reuses it forever
	beltSprite(dir, back, right, left, capBack, capFront, frame) {
		const key = `${dir}${back ? 1 : 0}${right ? 1 : 0}${left ? 1 : 0}${capBack ? 1 : 0}${capFront ? 1 : 0}_${frame}`;
		let c = this.beltCache.get(key);
		if (c) return c;

		c = document.createElement("canvas");
		c.width = c.height = TILE * BAKE;
		const g = c.getContext("2d");
		g.scale(BAKE, BAKE);

		// Reuse the existing drawing code by pointing it at the offscreen canvas for a moment
		const main = this.ctx;
		this.ctx = g;
		this.drawBelt(0, 0, dir, frame, { 1: right, 2: back, 3: left }, capBack, capFront);
		this.ctx = main;

		this.beltCache.set(key, c);
		return c;
	},

	drawBeltCached(px, py, dir, speed, inputs, capFront = false) {
		const lone = !inputs[2] && !inputs[1] && !inputs[3]; // nothing feeds this belt at all
		const back = !!inputs[2] || lone;
		const frame = Math.floor(this.time * speed * TILE) % BELT_FRAMES;
		const sprite = this.beltSprite(dir, back, !!inputs[1], !!inputs[3], lone, capFront, frame);
		this.ctx.drawImage(sprite, px, py, TILE, TILE);
	},
};
