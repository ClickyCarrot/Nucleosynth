import { MACHINE_BY_ID } from "../data/index.js";
import { createTile } from "./tiles.js";

const STORAGE_KEY = "chem-factory-save";

// Bumped to 2 because the machines changed completely.
// Saves from version 1 are ignored instead of loading half-broken.
export const SAVE_VERSION = 2;

export function serialize(world) {
	return {
		version: SAVE_VERSION,
		money: world.money,
		unlocked: [...world.unlocked],
		tiles: [...world.tiles.values()].map((t) => ({
			def: t.defId,
			x: t.x,
			y: t.y,
			dir: t.dir,
			state: t.saveState(),
		})),
	};
}

export function deserialize(data, world) {
	// Future: if (data.version < 3) data = migrateV2toV3(data);
	world.money = data.money;
	world.unlocked = new Set(data.unlocked);
	world.tiles.clear();
	for (const s of data.tiles) {
		const def = MACHINE_BY_ID[s.def];
		if (!def) continue; // content that was removed from the game
		const tile = createTile(def, s.x, s.y, s.dir);
		tile.loadState(s.state ?? {});
		world.tiles.set(world.key(s.x, s.y), tile);
	}
}

export function saveToStorage(world) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize(world)));
}

export function loadFromStorage(world) {
	const raw = localStorage.getItem(STORAGE_KEY);
	if (!raw) return false;
	try {
		const data = JSON.parse(raw);
		if (data.version !== SAVE_VERSION) {
			console.warn("Save is from an older version, starting fresh.");
			return false;
		}
		deserialize(data, world);
		return true;
	} catch (err) {
		console.error("Could not load save:", err);
		return false;
	}
}

export function resetSave() {
	localStorage.removeItem(STORAGE_KEY);
}
