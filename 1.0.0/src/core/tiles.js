import { ITEMS, ELEMENTS } from "../data/index.js";

export const DIRS = [
	{ x: 1, y: 0 }, // 0 right
	{ x: 0, y: 1 }, // 1 down
	{ x: -1, y: 0 }, // 2 left
	{ x: 0, y: -1 }, // 3 up
];

export const HUB = 0.35;

// Items on a belt travel from progress 0 (where they entered) to 1 (the exit edge).
// Every belt takes the same time to cross, whether it is straight or curved.
const SPACING = 0.5; // minimum gap between items in progress units: two items per tile
const EPS = 1e-6; // tolerance so floating point error never causes a stall

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Which side of `tile` is `from` on? Returns an index into DIRS, or null if unknown.
function sideToward(tile, from) {
	if (!from) return null;
	const dx = from.x - tile.x;
	const dy = from.y - tile.y;
	const i = DIRS.findIndex((d) => d.x === dx && d.y === dy);
	return i === -1 ? null : i;
}

// Which of a belt's three non-front sides have something feeding into them?
// Keys are relative to the belt's direction: 1 = one side, 2 = back, 3 = the other side.
// Works for a belt that doesn't exist yet, which is how the placement preview uses it.
export function beltInputs(world, x, y, dir) {
	const result = { 1: false, 2: false, 3: false };
	for (const rel of [1, 2, 3]) {
		const d = DIRS[(dir + rel) % 4];
		const n = world.get(x + d.x, y + d.y);
		result[rel] = !!n && n.feeds(x, y);
	}
	return result;
}

export class Tile {
	directional = true;

	constructor(x, y, dir = 0, params = {}) {
		this.x = x;
		this.y = y;
		this.dir = dir;
		this.params = params;
		this.defId = null; // set by createTile
	}

	// Does this tile push items into the tile at (x, y)?
	feeds(x, y) {
		if (!this.directional) return false;
		const d = DIRS[this.dir];
		return this.x + d.x === x && this.y + d.y === y;
	}

	// Free room at this tile's entry edge. null = refuses items from `from`, Infinity = no limit.
	room(kind, from, world) {
		return this.canAccept(kind, from, world) ? Infinity : null;
	}

	// Is it `from`'s turn to push an item in? Only matters for tiles with several inputs.
	hasTurn(from, world) {
		return true;
	}

	// Does this tile have an item ready to push into the tile at (x, y) right now?
	isWaiting(x, y) {
		return false;
	}

	// Is this tile backed up, so sending it more items would just make them wait?
	jammed() {
		return false;
	}

	canAccept(kind, from, world) {
		return false;
	}
	accept(kind, world, from, carry) {}
	update(dt, world) {}
	saveState() {
		return {};
	}
	loadState(state) {}
}

export class Belt extends Tile {
	constructor(x, y, dir, params) {
		super(x, y, dir, params);
		// { kind, progress, side, born }
		// progress: 0 at the entry edge, 1 at the exit edge (items[0] is the front)
		// side: index into DIRS of the edge the item came in through
		// born: the tick the item arrived on, so it isn't moved twice in one tick
		this.items = [];
		this.speed = params.speed ?? 1.5; // tiles per second
		this.spacing = SPACING;
		this.lastSide = null; // which side the most recent item came from
		this.stalled = false; // true when the front item couldn't move this tick
	}

	// 0 = front, 1 and 3 = the two sides, 2 = back
	relative(side) {
		return (side - this.dir + 4) % 4;
	}

	inputs(world) {
		return beltInputs(world, this.x, this.y, this.dir);
	}

	// Has this belt got an item at its end that wants to move on?
	isWaiting() {
		const front = this.items[0];
		return !!front && front.progress >= 1 - this.spacing - EPS;
	}

	// Backed up: the line isn't moving and there is no room at the start for another item
	jammed() {
		const last = this.items[this.items.length - 1];
		return this.stalled && !!last && last.progress < this.spacing - EPS;
	}

	// Is there a belt, source, splitter, etc. on `side` that is feeding this belt and has an item ready?
	waitingAt(world, side) {
		const d = DIRS[side];
		const n = world.get(this.x + d.x, this.y + d.y);
		return !!n && n.feeds(this.x, this.y) && n.isWaiting(this.x, this.y);
	}

	// Inputs take turns. The order is back, one side, the other side, starting just after
	// whoever went last. An input may only enter if no input earlier in that order is waiting.
	hasTurn(from, world) {
		const side = sideToward(this, from);
		if (side === null) return true;
		if (side === this.dir) return false;

		const order = [(this.dir + 2) % 4, (this.dir + 1) % 4, (this.dir + 3) % 4];
		const start = (order.indexOf(this.lastSide) + 1) % 3; // not found = start at the back

		for (let k = 0; k < 3; k++) {
			const s = order[(start + k) % 3];
			if (s === side) return true;
			if (this.waitingAt(world, s)) return false;
		}
		return true;
	}

	// How far the last item has travelled, which is the free room at the entry edge.
	// Whatever side an item enters from, it starts at progress 0.
	room(kind, from, world) {
		const side = sideToward(this, from);
		if (side === this.dir) return null; // belts never take items from their front
		const last = this.items[this.items.length - 1];
		return last ? last.progress : Infinity;
	}

	canAccept(kind, from, world) {
		const room = this.room(kind, from, world);
		if (room === null || room < this.spacing - EPS) return false;
		return !world || this.hasTurn(from, world);
	}

	// `carry` is how far the item already travelled past the previous belt's end
	accept(kind, world, from, carry = 0) {
		const side = sideToward(this, from) ?? (this.dir + 2) % 4;
		this.items.push({ kind, progress: Math.min(carry, 0.99), side, born: world.tickId });
		this.lastSide = side;
	}

	// Where an item is, in tile units from the tile centre (-0.5 to 0.5)
	itemPoint(it) {
		const rel = this.relative(it.side);
		let lx, ly; // local coordinates where the belt faces +x

		if (rel === 2 || rel === 0) {
			lx = it.progress - 0.5;
			ly = 0;
		} else {
			// Quarter circle from the side edge to the front edge
			const phi = it.progress * (Math.PI / 2);
			lx = 0.5 - 0.5 * Math.cos(phi);
			ly = (rel === 1 ? 1 : -1) * (0.5 - 0.5 * Math.sin(phi));
		}

		const f = DIRS[this.dir];
		const r = DIRS[(this.dir + 1) % 4];
		return { x: f.x * lx + r.x * ly, y: f.y * lx + r.y * ly };
	}

	update(dt, world) {
		const items = this.items;
		if (!items.length) {
			this.stalled = false;
			return;
		}

		const step = this.speed * dt;
		const d = DIRS[this.dir];
		const next = world.get(this.x + d.x, this.y + d.y);
		let moved = false; // did the front of the line make progress this tick?

		let i = 0;
		while (i < items.length) {
			const it = items[i];
			const before = it.progress;

			// The furthest this item may go: behind the item ahead of it. For the front item
			// it is as far as the next tile allows, which keeps spacing across belt boundaries.
			let limit;
			let turn = false;
			if (i > 0) {
				limit = items[i - 1].progress - this.spacing;
			} else {
				const room = next ? next.room(it.kind, this, world) : null;
				if (room === null) {
					limit = 1;
				} else {
					limit = 1 + room - this.spacing + EPS;
					turn = next.hasTurn(this, world);
					// Without a turn the item can wait at the end, but not cross into the next tile
					if (!turn) limit = Math.min(limit, 1);
				}
			}

			// Items handed over earlier this tick have already moved
			let p = it.born === world.tickId ? it.progress : it.progress + step;
			p = Math.min(p, limit);
			it.progress = Math.max(p, it.progress); // never slide backwards

			if (i === 0 && (it.progress > before + 1e-9 || it.born === world.tickId)) moved = true;

			// Past the end, the next tile has room and it's our turn: hand over,
			// keeping the leftover distance
			if (i === 0 && turn && limit >= 1 && it.progress >= 1) {
				next.accept(it.kind, world, this, it.progress - 1);
				items.shift();
				moved = true;
				continue; // the next item is now the front
			}

			i++;
		}

		this.stalled = !moved;
	}

	saveState() {
		return {
			items: this.items.map(({ kind, progress, side }) => ({ kind, progress, side })),
		};
	}

	loadState(s) {
		// Older saves have no `side`, and a rotated belt can't keep a side that is now its front
		this.items = (s.items ?? []).map((it) => ({
			kind: it.kind,
			progress: Math.min(Math.max(it.progress ?? 0, 0), 1),
			side: it.side === undefined || it.side === this.dir ? (this.dir + 2) % 4 : it.side,
		}));
	}
}

// ---------- Splitter ----------

// Outputs, relative to the splitter's direction: front, right-hand side, left-hand side
const OUT_REL = [0, 1, 3];

// Where the incoming item stops to choose an output, as progress through the tile.
// Past this point it follows one of the three output paths to the edge.


// Items move this much faster on the way out, so a single output can still carry a full belt
const LANE_BOOST = 1.5;

// Wraps any number into 0-9
const cycle10 = (v) => ((Math.round(v) % 10) + 10) % 10;

export class Splitter extends Tile {
	constructor(x, y, dir, params) {
		super(x, y, dir, params);
		this.speed = params.speed ?? 1.5; // tiles per second

		// IMPORTANT: copy the array. `params` comes from machines.json and is shared by every
		// splitter, so editing it in place would change all of them at once.
		this.weights = [0, 1, 2].map((o) => cycle10(params.weights?.[o] ?? 1));
		this.credit = [0, 0, 0]; // running "owed" amount per output, used by chooseOut

		this.slot = null; // item travelling from the back edge to the hub: { kind, progress, born }
		this.lanes = [null, null, null]; // one item per output: { kind, progress, out, born }
		this.waiting = false; // true while the item at the hub has nowhere to go
	}

	// Set one output's weight (0 to 9, wraps around: 9 + 1 = 0 and 0 - 1 = 9)
	setWeight(o, value) {
		this.weights[o] = cycle10(value);
		this.credit = [0, 0, 0];
	}

	// Every item currently inside, for drawing
	get items() {
		return [this.slot, ...this.lanes].filter(Boolean);
	}

	outDir(o) {
		return (this.dir + OUT_REL[o]) % 4;
	}

	outTile(world, o) {
		const d = DIRS[this.outDir(o)];
		return world.get(this.x + d.x, this.y + d.y);
	}

	// Only the back is an input
	acceptsFrom(from) {
		return sideToward(this, from) === (this.dir + 2) % 4;
	}

	feeds(x, y) {
		return OUT_REL.some((rel) => {
			const d = DIRS[(this.dir + rel) % 4];
			return this.x + d.x === x && this.y + d.y === y;
		});
	}

	// Is there an item on its way out toward the tile at (x, y)?
	isWaiting(x, y) {
		return this.lanes.some((it, o) => {
			if (!it) return false;
			const d = DIRS[this.outDir(o)];
			return this.x + d.x === x && this.y + d.y === y;
		});
	}

	jammed() {
		return this.waiting;
	}

	// Free room at the entry: how far the most recent item has travelled
	room(kind, from, world) {
		if (!this.acceptsFrom(from)) return null;
		let tail = Infinity;
		for (const it of this.items) tail = Math.min(tail, it.progress);
		return tail;
	}

	canAccept(kind, from, world) {
		const room = this.room(kind, from, world);
		return room !== null && room >= SPACING - EPS;
	}

	accept(kind, world, from, carry = 0) {
		this.slot = { kind, progress: Math.min(carry, HUB - 0.01), born: world.tickId };
	}

	// Weighted round-robin. An output is skipped if its weight is 0, it has no tile, the tile
	// refuses items, it is jammed, or its lane is still occupied. Skipped outputs don't build
	// up credit, so when they free up they rejoin the rotation without a burst of catch-up.
	chooseOut(kind, world) {
		const open = [];
		for (let o = 0; o < 3; o++) {
			if (this.weights[o] <= 0) continue;
			if (this.lanes[o]) continue;
			const next = this.outTile(world, o);
			if (!next || next.jammed()) continue;
			if (next.room(kind, this, world) === null) continue;
			open.push(o);
		}
		if (!open.length) return -1;

		let total = 0;
		let best = open[0];
		for (const o of open) {
			this.credit[o] += this.weights[o];
			total += this.weights[o];
			if (this.credit[o] > this.credit[best]) best = o;
		}
		this.credit[best] -= total;
		return best;
	}

	// Where an item is, in tile units from the tile centre (-0.5 to 0.5)
	itemPoint(it) {
		let lx, ly; // local coordinates where the splitter faces +x

		if (it.out === undefined || it.out === 0) {
			lx = it.progress - 0.5;
			ly = 0;
		} else {
			// Curve from the hub toward a side edge: leaves the hub heading forward,
			// arrives at the edge heading sideways, like a belt entered from its back.
			const t = (it.progress - HUB) / (1 - HUB);
			lx = -(0.5 - HUB) * (1 - t) * (1 - t);
			ly = (it.out === 1 ? 1 : -1) * 0.5 * t * t;
		}

		const f = DIRS[this.dir];
		const r = DIRS[(this.dir + 1) % 4];
		return { x: f.x * lx + r.x * ly, y: f.y * lx + r.y * ly };
	}

	update(dt, world) {
		const step = this.speed * dt;
		this.waiting = false;

		// Items on their way out: move toward the edge and hand over to whatever is there
		for (let o = 0; o < 3; o++) {
			const it = this.lanes[o];
			if (!it) continue;

			const next = this.outTile(world, o);
			const room = next ? next.room(it.kind, this, world) : null;

			let limit = 1;
			let turn = false;
			if (room !== null) {
				limit = 1 + room - SPACING + EPS;
				turn = next.hasTurn(this, world);
				if (!turn) limit = Math.min(limit, 1);
			}

			let p = it.born === world.tickId ? it.progress : it.progress + step * LANE_BOOST;
			p = Math.min(p, limit);
			it.progress = Math.max(p, it.progress);

			if (turn && limit >= 1 && it.progress >= 1) {
				next.accept(it.kind, world, this, it.progress - 1);
				this.lanes[o] = null;
			}
		}

		// The item travelling from the back edge to the hub
		const it = this.slot;
		if (!it) return;

		let p = it.born === world.tickId ? it.progress : it.progress + step;
		if (p >= HUB) {
			const o = this.chooseOut(it.kind, world);
			if (o !== -1) {
				this.lanes[o] = { kind: it.kind, progress: p, out: o, born: world.tickId };
				this.slot = null;
				return;
			}
			p = HUB; // every allowed output is blocked: wait at the hub
			this.waiting = true;
		}
		it.progress = Math.max(p, it.progress);
	}

	saveState() {
		const strip = (it) => (it ? { kind: it.kind, progress: it.progress, out: it.out } : null);
		return {
			weights: [...this.weights],
			slot: strip(this.slot),
			lanes: this.lanes.map(strip),
		};
	}

	loadState(s) {
		const load = (it, out) =>
			it ? { kind: it.kind, progress: clamp(it.progress ?? 0, 0, 1), out, born: -1 } : null;

		if (Array.isArray(s.weights)) {
			this.weights = [0, 1, 2].map((o) => cycle10(s.weights[o] ?? 1));
		}
		this.slot = s.slot ? { ...load(s.slot), progress: Math.min(s.slot.progress ?? 0, HUB) } : null;
		this.lanes = [0, 1, 2].map((o) => load(s.lanes?.[o], o));
	}
}

export class Source extends Tile {
	constructor(x, y, dir, params) {
		super(x, y, dir, params);
		this.kind = params.kind ?? "proton"; // what this source produces
		this.rate = params.rate ?? 1; // items per second
		this.timer = 0;
	}

	setKind(kind) {
		if (!ITEMS[kind]) return;
		this.kind = kind;
	}

	// Ready to output as soon as its timer has run out
	isWaiting() {
		return this.timer >= 1 / this.rate;
	}

	update(dt, world) {
		this.timer += dt;
		if (this.timer >= 1 / this.rate) {
			const d = DIRS[this.dir];
			const next = world.get(this.x + d.x, this.y + d.y);
			if (next && next.canAccept(this.kind, this, world)) {
				next.accept(this.kind, world, this);
				this.timer = 0;
			}
		}
	}

	saveState() {
		return { kind: this.kind, timer: this.timer };
	}
	loadState(s) {
		if (ITEMS[s.kind]) this.kind = s.kind;
		this.timer = s.timer ?? 0;
	}
}

// ---------- Fuser ----------

export class Fuser extends Tile {
	constructor(x, y, dir, params) {
		super(x, y, dir, params);
		this.recipe = ELEMENTS[params.recipe] ? params.recipe : null; // an id from elements.json
		this.craftTime = params.craftTime ?? 0.5; // seconds to build one atom
		this.bufferBatches = params.bufferBatches ?? 2; // how many full recipes each buffer can hold

		this.buffer = {}; // particles waiting inside: { proton: 3, neutron: 1 }
		this.crafting = null; // seconds spent on the current atom, or null when idle
		this.output = null; // a finished atom waiting to leave through the front
	}

	// Switching recipe empties the buffers. A finished atom waiting to leave is kept.
	setRecipe(id) {
		if (!ELEMENTS[id] || id === this.recipe) return;
		this.recipe = id;
		this.buffer = {};
		this.crafting = null;
	}

	capacity(need) {
		return need * this.bufferBatches;
	}

	// 0 to 1, for drawing a progress indicator later
	// Seconds to build one atom of the current recipe, from elements.json.
	// params.craftTime is only a fallback for recipes that don't set one.
	get fuseTime() {
		return ELEMENTS[this.recipe]?.fuseTime ?? this.craftTime;
	}

	// 0 to 1, for drawing the progress ring
	get progress() {
		return this.crafting === null ? 0 : Math.min(this.crafting / this.fuseTime, 1);
	}

	hasIngredients(recipe) {
		return Object.entries(recipe.inputs).every(([kind, n]) => (this.buffer[kind] ?? 0) >= n);
	}

	// Three input sides (everything except the front), and only particles the recipe still needs
	canAccept(kind, from, world) {
		const recipe = ELEMENTS[this.recipe];
		const need = recipe?.inputs[kind];
		if (!need) return false;
		if (sideToward(this, from) === this.dir) return false;
		return (this.buffer[kind] ?? 0) < this.capacity(need);
	}

	accept(kind, world, from, carry) {
		this.buffer[kind] = (this.buffer[kind] ?? 0) + 1;
	}

	// A finished atom is waiting to leave
	isWaiting() {
		return !!this.output;
	}

	tryOutput(world) {
		if (!this.output) return;
		const d = DIRS[this.dir];
		const next = world.get(this.x + d.x, this.y + d.y);
		if (next && next.canAccept(this.output, this, world)) {
			next.accept(this.output, world, this);
			this.output = null;
		}
	}

	update(dt, world) {
		const recipe = ELEMENTS[this.recipe];

		// Finish the atom being built
		if (recipe && this.crafting !== null) {
			this.crafting += dt;
			if (this.crafting >= this.fuseTime) {
				this.output = this.recipe;
				this.crafting = null;
			}
		}

		this.tryOutput(world);

		// Start the next one: consume a full recipe from the buffers
		if (recipe && this.crafting === null && !this.output && this.hasIngredients(recipe)) {
			for (const [kind, n] of Object.entries(recipe.inputs)) this.buffer[kind] -= n;
			this.crafting = 0;
		}
	}

	saveState() {
		return {
			recipe: this.recipe,
			buffer: { ...this.buffer },
			crafting: this.crafting,
			output: this.output,
		};
	}

	loadState(s) {
		if (ELEMENTS[s.recipe]) this.recipe = s.recipe;
		const recipe = ELEMENTS[this.recipe];

		// Only keep buffers the recipe still uses, clamped to what they can hold
		this.buffer = {};
		for (const [kind, need] of Object.entries(recipe?.inputs ?? {})) {
			this.buffer[kind] = clamp(Math.floor(s.buffer?.[kind] ?? 0), 0, this.capacity(need));
		}

		this.output = ELEMENTS[s.output] ? s.output : null;
		this.crafting = this.crafting =
			recipe && typeof s.crafting === "number" ? clamp(s.crafting, 0, this.fuseTime) : null;
	}
}

export class Seller extends Tile {
	directional = false;

	canAccept() {
		return true;
	}
	accept(kind, world) {
		world.money += ITEMS[kind]?.value ?? 0;
	}
}

// To add a new kind of tile: write the class above, add one line here,
// then use its name as "type" in machines.json.
const TYPES = { belt: Belt, source: Source, seller: Seller, splitter: Splitter, fuser: Fuser };

export function createTile(def, x, y, dir) {
	const Cls = TYPES[def.type];
	if (!Cls) throw new Error(`machines.json: unknown tile type "${def.type}"`);
	const tile = new Cls(x, y, dir, def.params ?? {});
	tile.defId = def.id;
	return tile;
}
