import { MACHINES, MACHINE_BY_ID } from "../data/index.js";
import { createTile } from "./tiles.js";
import { GRID, START_MONEY } from "../config.js";

export class World {
	constructor() {
		this.tiles = new Map();
		this.money = START_MONEY;
		this.unlocked = new Set(MACHINES.filter((m) => m.unlocked).map((m) => m.id));
		this.tickId = 0;
		this.version = 0;
		this.transfers = [];
		this.transferSpeed = 1.5; // tiles per second; keep in sync with the default belt speed
	}

	key(x, y) {
		return x + "," + y;
	}
	get(x, y) {
		return this.tiles.get(this.key(x, y));
	}
	inBounds(x, y) {
		return x >= 0 && y >= 0 && x < GRID && y < GRID;
	}

	unlock(id) {
		this.unlocked.add(id);
	}

	build(defId, x, y, dir) {
		const def = MACHINE_BY_ID[defId];
		if (!def || !(def.unlocked || this.unlocked.has(defId)) || !this.inBounds(x, y)) return false;

		const old = this.get(x, y);
		// Skip identical tiles so dragging over existing belts doesn't charge or reset them
		if (old && old.defId === defId && old.dir === dir) return false;

		const refund = old ? MACHINE_BY_ID[old.defId].cost : 0;
		if (this.money + refund < def.cost) return false;

		this.money += refund - def.cost;

		const tile = createTile(def, x, y, dir);
		// Same type placed again (a rotation): keep its settings, like a source's material
		if (old && old.defId === defId) tile.loadState(old.saveState());

		this.tiles.set(this.key(x, y), tile);
		this.version++;
		return true;
	}

	erase(x, y) {
		const old = this.get(x, y);
		if (!old) return;
		this.money += MACHINE_BY_ID[old.defId].cost;
		this.tiles.delete(this.key(x, y));
		this.version++;
	}

	tick(dt) {
		this.transfers = this.transfers.filter((event) => event.age < event.duration);
		this.tickId++;
		for (const t of this.tiles.values()) t.update(dt, this);
		for (const event of this.transfers) event.age += dt;
	}

	recordTransfer(kind, from, to) {
		if (!from || !to) return;

		const fromType = MACHINE_BY_ID[from.defId]?.type;
		const toType = MACHINE_BY_ID[to.defId]?.type;
		if (
			!fromType ||
			!toType ||
			fromType === "belt" ||
			toType === "belt" ||
			fromType === "splitter" ||
			toType === "splitter"
		) {
			return;
		}

		const distance = Math.hypot(to.x - from.x, to.y - from.y);
		const duration = distance / this.transferSpeed;

		this.transfers.push({
			kind,
			fromX: from.x,
			fromY: from.y,
			toX: to.x,
			toY: to.y,
			age: 0,
			duration,
		});
	}
}
