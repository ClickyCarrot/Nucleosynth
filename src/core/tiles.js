import { ITEMS, ELEMENTS, COMPOUNDS } from "../data/index.js";
import { recordTutorialSale } from "../tutorial.js";

export const DIRS = [
	{ x: 1, y: 0 },
	{ x: 0, y: 1 },
	{ x: -1, y: 0 },
	{ x: 0, y: -1 },
];

export const HUB = 0.35;

const SPACING = 0.5;
const EPS = 1e-6;
const STOP_MARGIN = 0.4;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function stopMargin(kind) {
	return STOP_MARGIN;
}

function sideToward(tile, from) {
	if (!from) return null;

	const dx = from.x - tile.x;
	const dy = from.y - tile.y;
	const i = DIRS.findIndex((d) => d.x === dx && d.y === dy);

	return i === -1 ? null : i;
}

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
		this.defId = null;
	}

	rotate() {
		if (!this.directional) return false;
		this.dir = (this.dir + 1) % 4;
		return true;
	}

	feeds(x, y) {
		if (!this.directional) return false;
		const d = DIRS[this.dir];
		return this.x + d.x === x && this.y + d.y === y;
	}

	room(kind, from, world) {
		return this.canAccept(kind, from, world) ? Infinity : null;
	}

	hasTurn(from, world) {
		return true;
	}

	isWaiting(x, y) {
		return false;
	}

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
		this.items = [];
		this.speed = params.speed ?? 1.5;
		this.spacing = SPACING;
		this.lastSide = null;
		this.stalled = false;
	}

	rotate() {
		if (!super.rotate()) return false;

		for (const item of this.items) {
			item.side = (item.side + 1) % 4;
		}

		if (this.lastSide !== null) {
			this.lastSide = (this.lastSide + 1) % 4;
		}

		this.stalled = false;
		return true;
	}

	relative(side) {
		return (side - this.dir + 4) % 4;
	}

	inputs(world) {
		return beltInputs(world, this.x, this.y, this.dir);
	}

	isWaiting() {
		const front = this.items[0];
		return !!front && front.progress >= 1 - this.spacing - EPS;
	}

	jammed() {
		const last = this.items[this.items.length - 1];
		return this.stalled && !!last && last.progress < this.spacing - EPS;
	}

	waitingAt(world, side) {
		const d = DIRS[side];
		const n = world.get(this.x + d.x, this.y + d.y);

		return !!n && n.feeds(this.x, this.y) && n.isWaiting(this.x, this.y);
	}

	hasTurn(from, world) {
		const side = sideToward(this, from);
		if (side === null) return true;
		if (side === this.dir) return false;

		const order = [(this.dir + 2) % 4, (this.dir + 1) % 4, (this.dir + 3) % 4];

		const start = (order.indexOf(this.lastSide) + 1) % 3;

		for (let k = 0; k < 3; k++) {
			const s = order[(start + k) % 3];
			if (s === side) return true;
			if (this.waitingAt(world, s)) return false;
		}

		return true;
	}

	room(kind, from, world) {
		const side = sideToward(this, from);
		if (side === this.dir) return null;

		const last = this.items[this.items.length - 1];
		return last ? last.progress : Infinity;
	}

	canAccept(kind, from, world) {
		const room = this.room(kind, from, world);

		if (room === null || room < this.spacing - EPS) return false;
		return !world || this.hasTurn(from, world);
	}

	accept(kind, world, from, carry = 0) {
		const side = sideToward(this, from) ?? (this.dir + 2) % 4;

		this.items.push({
			kind,
			progress: Math.min(carry, 0.99),
			side,
			born: world.tickId,
		});

		this.lastSide = side;
	}

	itemPoint(it) {
		const rel = this.relative(it.side);
		let lx;
		let ly;

		if (rel === 2 || rel === 0) {
			lx = it.progress - 0.5;
			ly = 0;
		} else {
			const phi = it.progress * (Math.PI / 2);
			lx = 0.5 - 0.5 * Math.cos(phi);
			ly = (rel === 1 ? 1 : -1) * (0.5 - 0.5 * Math.sin(phi));
		}

		const f = DIRS[this.dir];
		const r = DIRS[(this.dir + 1) % 4];

		return {
			x: f.x * lx + r.x * ly,
			y: f.y * lx + r.y * ly,
		};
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
		let moved = false;
		let i = 0;

		while (i < items.length) {
			const it = items[i];
			const before = it.progress;
			let limit;
			let turn = false;

			if (i > 0) {
				limit = items[i - 1].progress - this.spacing;
			} else {
				const room = next ? next.room(it.kind, this, world) : null;

				if (room === null) {
					limit = 1 - stopMargin(it.kind);
				} else {
					limit = 1 + room - this.spacing + EPS;
					turn = next.hasTurn(this, world);

					if (!turn) {
						limit = Math.min(limit, 1 - stopMargin(it.kind));
					}
				}
			}

			let p = it.born === world.tickId ? it.progress : it.progress + step;

			p = Math.min(p, limit);
			it.progress = Math.max(p, it.progress);

			if (i === 0 && (it.progress > before + 1e-9 || it.born === world.tickId)) {
				moved = true;
			}

			if (i === 0 && turn && limit >= 1 && it.progress >= 1) {
				world.recordTransfer(it.kind, this, next);
				next.accept(it.kind, world, this, it.progress - 1);
				items.shift();
				moved = true;
				continue;
			}

			i++;
		}

		this.stalled = !moved;
	}

	saveState() {
		return {
			items: this.items.map(({ kind, progress, side }) => ({
				kind,
				progress,
				side,
			})),
		};
	}

	loadState(s) {
		this.items = (s.items ?? []).map((it) => ({
			kind: it.kind,
			progress: Math.min(Math.max(it.progress ?? 0, 0), 1),
			side: it.side === undefined || it.side === this.dir ? (this.dir + 2) % 4 : it.side,
		}));
	}
}

const OUT_REL = [0, 1, 3];
const LANE_BOOST = 1.5;
const cycle10 = (v) => ((Math.round(v) % 10) + 10) % 10;

export class Splitter extends Tile {
	constructor(x, y, dir, params) {
		super(x, y, dir, params);

		this.speed = params.speed ?? 1.5;
		this.weights = [0, 1, 2].map((o) => cycle10(params.weights?.[o] ?? 1));
		this.credit = [0, 0, 0];
		this.slot = null;
		this.lanes = [null, null, null];
		this.waiting = false;
	}

	setWeight(o, value) {
		this.weights[o] = cycle10(value);
		this.credit = [0, 0, 0];
	}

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

	acceptsFrom(from) {
		return sideToward(this, from) === (this.dir + 2) % 4;
	}

	feeds(x, y) {
		return OUT_REL.some((rel) => {
			const d = DIRS[(this.dir + rel) % 4];
			return this.x + d.x === x && this.y + d.y === y;
		});
	}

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

	room(kind, from, world) {
		if (!this.acceptsFrom(from)) return null;

		let tail = Infinity;
		for (const it of this.items) {
			tail = Math.min(tail, it.progress);
		}

		return tail;
	}

	canAccept(kind, from, world) {
		const room = this.room(kind, from, world);
		return room !== null && room >= SPACING - EPS;
	}

	accept(kind, world, from, carry = 0) {
		this.slot = {
			kind,
			progress: Math.min(carry, HUB - 0.01),
			born: world.tickId,
		};
	}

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

			if (this.credit[o] > this.credit[best]) {
				best = o;
			}
		}

		this.credit[best] -= total;
		return best;
	}

	itemPoint(it) {
		let lx;
		let ly;

		if (it.out === undefined || it.out === 0) {
			lx = it.progress - 0.5;
			ly = 0;
		} else {
			const t = (it.progress - HUB) / (1 - HUB);
			lx = -(0.5 - HUB) * (1 - t) * (1 - t);
			ly = (it.out === 1 ? 1 : -1) * 0.5 * t * t;
		}

		const f = DIRS[this.dir];
		const r = DIRS[(this.dir + 1) % 4];

		return {
			x: f.x * lx + r.x * ly,
			y: f.y * lx + r.y * ly,
		};
	}

	update(dt, world) {
		const step = this.speed * dt;
		this.waiting = false;

		for (let o = 0; o < 3; o++) {
			const it = this.lanes[o];
			if (!it) continue;

			const next = this.outTile(world, o);
			const room = next ? next.room(it.kind, this, world) : null;
			const stop = 1 - stopMargin(it.kind);

			let limit = stop;
			let turn = false;

			if (room !== null) {
				limit = 1 + room - SPACING + EPS;
				turn = next.hasTurn(this, world);

				if (!turn) limit = Math.min(limit, stop);
			}

			let p = it.born === world.tickId ? it.progress : it.progress + step * LANE_BOOST;

			p = Math.min(p, limit);
			it.progress = Math.max(p, it.progress);

			if (turn && limit >= 1 && it.progress >= 1) {
				world.recordTransfer(it.kind, this, next);
				next.accept(it.kind, world, this, it.progress - 1);
				this.lanes[o] = null;
			}
		}

		const it = this.slot;
		if (!it) return;

		let p = it.born === world.tickId ? it.progress : it.progress + step;

		if (p >= HUB) {
			const o = this.chooseOut(it.kind, world);

			if (o !== -1) {
				this.lanes[o] = {
					kind: it.kind,
					progress: p,
					out: o,
					born: world.tickId,
				};

				this.slot = null;
				return;
			}

			p = HUB;
			this.waiting = true;
		}

		it.progress = Math.max(p, it.progress);
	}

	saveState() {
		const strip = (it) =>
			it ?
				{
					kind: it.kind,
					progress: it.progress,
					out: it.out,
				}
			:	null;

		return {
			weights: [...this.weights],
			slot: strip(this.slot),
			lanes: this.lanes.map(strip),
		};
	}

	loadState(s) {
		const load = (it, out) =>
			it ?
				{
					kind: it.kind,
					progress: clamp(it.progress ?? 0, 0, 1),
					out,
					born: -1,
				}
			:	null;

		if (Array.isArray(s.weights)) {
			this.weights = [0, 1, 2].map((o) => cycle10(s.weights[o] ?? 1));
		}

		this.slot =
			s.slot ?
				{
					...load(s.slot),
					progress: Math.min(s.slot.progress ?? 0, HUB),
				}
			:	null;

		this.lanes = [0, 1, 2].map((o) => load(s.lanes?.[o], o));
	}
}

export class Source extends Tile {
	constructor(x, y, dir, params) {
		super(x, y, dir, params);
		this.kind = params.kind ?? "proton";
		this.rate = params.rate ?? 1;
		this.timer = 0;
	}

	setKind(kind) {
		if (!ITEMS[kind]) return;
		this.kind = kind;
	}

	isWaiting() {
		return this.timer >= 1 / this.rate;
	}

	update(dt, world) {
		this.timer += dt;

		if (this.timer >= 1 / this.rate) {
			const d = DIRS[this.dir];
			const next = world.get(this.x + d.x, this.y + d.y);

			if (next && next.canAccept(this.kind, this, world)) {
				world.recordTransfer(this.kind, this, next);
				next.accept(this.kind, world, this);
				this.timer = 0;
			}
		}
	}

	saveState() {
		return {
			kind: this.kind,
			timer: this.timer,
		};
	}

	loadState(s) {
		if (ITEMS[s.kind]) this.kind = s.kind;
		this.timer = s.timer ?? 0;
	}
}

class Crafter extends Tile {
	get table() {
		return ELEMENTS;
	}

	constructor(x, y, dir, params) {
		super(x, y, dir, params);

		this.recipe = this.table[params.recipe] ? params.recipe : null;
		this.craftTime = params.craftTime ?? 0.5;
		this.bufferBatches = params.bufferBatches ?? 2;
		this.buffer = {};
		this.crafting = null;
		this.output = null;
	}

	setRecipe(id) {
		if (!this.table[id] || id === this.recipe) return;

		this.recipe = id;
		this.buffer = {};
		this.crafting = null;
	}

	capacity(need) {
		return need * this.bufferBatches;
	}

	get fuseTime() {
		return this.table[this.recipe]?.fuseTime ?? this.craftTime;
	}

	get progress() {
		return this.crafting === null ? 0 : Math.min(this.crafting / this.fuseTime, 1);
	}

	hasIngredients(recipe) {
		return Object.entries(recipe.inputs).every(([kind, n]) => (this.buffer[kind] ?? 0) >= n);
	}

	canAccept(kind, from, world) {
		const recipe = this.table[this.recipe];
		const need = recipe?.inputs[kind];

		if (!need) return false;
		if (sideToward(this, from) === this.dir) return false;

		return (this.buffer[kind] ?? 0) < this.capacity(need);
	}

	accept(kind, world, from, carry) {
		this.buffer[kind] = (this.buffer[kind] ?? 0) + 1;
	}

	isWaiting() {
		return !!this.output;
	}

	tryOutput(world) {
		if (!this.output) return;

		const d = DIRS[this.dir];
		const next = world.get(this.x + d.x, this.y + d.y);

		if (next && next.canAccept(this.output, this, world)) {
			world.recordTransfer(this.output, this, next);
			next.accept(this.output, world, this);
			this.output = null;
		}
	}

	update(dt, world) {
		const recipe = this.table[this.recipe];

		if (recipe && this.crafting !== null) {
			this.crafting += dt;

			if (this.crafting >= this.fuseTime) {
				this.output = this.recipe;
				this.crafting = null;
			}
		}

		this.tryOutput(world);

		if (recipe && this.crafting === null && !this.output && this.hasIngredients(recipe)) {
			for (const [kind, n] of Object.entries(recipe.inputs)) {
				this.buffer[kind] -= n;
			}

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
		if (this.table[s.recipe]) this.recipe = s.recipe;
		const recipe = this.table[this.recipe];

		this.buffer = {};

		for (const [kind, need] of Object.entries(recipe?.inputs ?? {})) {
			this.buffer[kind] = clamp(Math.floor(s.buffer?.[kind] ?? 0), 0, this.capacity(need));
		}

		this.output = this.table[s.output] ? s.output : null;

		this.crafting =
			recipe && typeof s.crafting === "number" ? clamp(s.crafting, 0, this.fuseTime) : null;
	}
}

export class Fuser extends Crafter {}

export class Reactor extends Crafter {
	get table() {
		return COMPOUNDS;
	}
}

export class Seller extends Tile {
	directional = false;

	canAccept() {
		return true;
	}

	accept(kind, world) {
		world.money += ITEMS[kind]?.value ?? 0;
		recordTutorialSale(world, kind);
	}
}

const TYPES = {
	belt: Belt,
	source: Source,
	seller: Seller,
	splitter: Splitter,
	fuser: Fuser,
	reactor: Reactor,
};

export function createTile(def, x, y, dir) {
	const Cls = TYPES[def.type];

	if (!Cls) {
		throw new Error(`machines.json: unknown tile type "${def.type}"`);
	}

	const tile = new Cls(x, y, dir, def.params ?? {});
	tile.defId = def.id;

	return tile;
}
