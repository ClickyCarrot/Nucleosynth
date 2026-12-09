import { MACHINE_BY_ID } from "../data/index.js";
import { createTile } from "./tiles.js";
import { normalizeTutorialState } from "../tutorial.js";

const LEGACY_KEY = "chem-factory-save";
const STORAGE_KEY = "nucleosynth-saves";

export const SAVE_VERSION = 2;
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

let activeSaveId = null;

export function serialize(world) {
	return {
		version: SAVE_VERSION,
		money: world.money,
		unlocked: [...world.unlocked],
		tutorial: normalizeTutorialState(world.tutorial),
		tiles: [...world.tiles.values()].map((tile) => ({
			def: tile.defId,
			x: tile.x,
			y: tile.y,
			dir: tile.dir,
			state: tile.saveState(),
		})),
	};
}

function validData(data) {
	return (
		data &&
		data.version === SAVE_VERSION &&
		Number.isFinite(data.money) &&
		Array.isArray(data.unlocked) &&
		Array.isArray(data.tiles)
	);
}

function buildTiles(data, world) {
	const tiles = new Map();

	for (const saved of data.tiles) {
		const def = MACHINE_BY_ID[saved.def];
		if (!def) continue;

		const tile = createTile(def, saved.x, saved.y, saved.dir);
		tile.loadState(saved.state ?? {});
		tiles.set(world.key(saved.x, saved.y), tile);
	}

	return tiles;
}

function applyData(data, tiles, world) {
	world.money = data.money;
	world.unlocked = new Set(data.unlocked);
	world.tiles = tiles;
	world.tutorial = normalizeTutorialState(data.tutorial);
	world.transfers = [];
	world.tickId = 0;
	world.version++;
}

export function deserialize(data, world) {
	if (!validData(data)) {
		throw new Error("This save is invalid or incompatible.");
	}

	const tiles = buildTiles(data, world);
	applyData(data, tiles, world);
}

function makeId() {
	return (
		globalThis.crypto?.randomUUID?.() ?? `save-${Date.now()}-${Math.random().toString(36).slice(2)}`
	);
}

function writeLibrary(library) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
}

function readLibrary() {
	const raw = localStorage.getItem(STORAGE_KEY);

	if (raw) {
		const library = JSON.parse(raw);

		if (library.version !== 1 || !Array.isArray(library.saves)) {
			throw new Error("The save library could not be read.");
		}

		return library;
	}

	const library = {
		version: 1,
		lastPlayedId: null,
		saves: [],
	};

	const legacyRaw = localStorage.getItem(LEGACY_KEY);

	if (legacyRaw) {
		let legacy;

		try {
			legacy = JSON.parse(legacyRaw);
		} catch {
			legacy = null;
		}

		if (validData(legacy)) {
			const id = makeId();
			const now = Date.now();

			library.saves.push({
				id,
				name: "My Factory",
				createdAt: now,
				updatedAt: now,
				data: legacy,
			});

			library.lastPlayedId = id;
		}
	}

	writeLibrary(library);
	return library;
}

function cleanName(name) {
	const cleaned = String(name).trim();

	if (!cleaned) throw new Error("Enter a name for your factory.");

	if (cleaned.length > 40) {
		throw new Error("Use a name with 40 characters or fewer.");
	}

	return cleaned;
}

export function listSaves() {
	return readLibrary()
		.saves.map((save) => ({
			id: save.id,
			name: save.name,
			createdAt: save.createdAt,
			updatedAt: save.updatedAt,
			money: save.data?.money ?? 0,
			machines: Array.isArray(save.data?.tiles) ? save.data.tiles.length : 0,
			compatible: validData(save.data),
		}))
		.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getContinueSave() {
	const library = readLibrary();

	const save =
		library.saves.find((entry) => entry.id === library.lastPlayedId && validData(entry.data)) ??
		library.saves
			.filter((entry) => validData(entry.data))
			.sort((a, b) => b.updatedAt - a.updatedAt)[0];

	return save ? { id: save.id, name: save.name } : null;
}

export function createSave(name, world) {
	const library = readLibrary();
	const id = makeId();
	const now = Date.now();

	library.saves.push({
		id,
		name: cleanName(name),
		createdAt: now,
		updatedAt: now,
		data: serialize(world),
	});

	library.lastPlayedId = id;
	writeLibrary(library);
	activeSaveId = id;

	return id;
}

export function loadSave(id, world) {
	const library = readLibrary();
	const save = library.saves.find((entry) => entry.id === id);

	if (!save) throw new Error("This save no longer exists.");

	if (!validData(save.data)) {
		throw new Error("This save is incompatible.");
	}

	const tiles = buildTiles(save.data, world);

	library.lastPlayedId = id;
	writeLibrary(library);

	applyData(save.data, tiles, world);

	activeSaveId = id;
	return true;
}

export function renameSave(id, name) {
	const library = readLibrary();
	const save = library.saves.find((entry) => entry.id === id);

	if (!save) throw new Error("This save no longer exists.");

	save.name = cleanName(name);
	writeLibrary(library);
}

export function deleteSave(id) {
	const library = readLibrary();

	library.saves = library.saves.filter((save) => save.id !== id);

	if (library.lastPlayedId === id) {
		library.lastPlayedId = null;
	}

	writeLibrary(library);

	if (activeSaveId === id) activeSaveId = null;
}

export function saveToStorage(world) {
	if (!activeSaveId) return false;

	const library = readLibrary();
	const save = library.saves.find((entry) => entry.id === activeSaveId);

	if (!save) return false;

	const data = serialize(world);

	if (!validData(data)) {
		throw new Error("The factory contains invalid save data.");
	}

	save.data = data;
	save.updatedAt = Date.now();
	library.lastPlayedId = activeSaveId;

	writeLibrary(library);
	return true;
}

export function loadFromStorage(world) {
	const save = getContinueSave();
	return save ? loadSave(save.id, world) : false;
}

export function resetSave() {
	if (activeSaveId) deleteSave(activeSaveId);
}

export function exportSave(id) {
	const library = readLibrary();
	const save = library.saves.find((entry) => entry.id === id);

	if (!save) throw new Error("This save no longer exists.");

	if (!validData(save.data)) {
		throw new Error("This save is incompatible.");
	}

	const backup = {
		format: "nucleosynth-backup",
		backupVersion: 1,
		exportedAt: Date.now(),
		name: save.name,
		data: save.data,
	};

	const blob = new Blob([JSON.stringify(backup, null, 2)], {
		type: "application/json",
	});

	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");

	const filename = save.name.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "factory";

	link.href = url;
	link.download = `${filename}.nucleosynth`;

	try {
		document.body.appendChild(link);
		link.click();
	} finally {
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}

function validateImport(data) {
	if (!validData(data)) {
		throw new Error("This backup is invalid or incompatible.");
	}

	if (!data.unlocked.every((id) => typeof id === "string")) {
		throw new Error("The backup contains invalid unlock data.");
	}

	const positions = new Set();

	for (const saved of data.tiles) {
		if (
			!saved ||
			typeof saved.def !== "string" ||
			!MACHINE_BY_ID[saved.def] ||
			!Number.isInteger(saved.x) ||
			!Number.isInteger(saved.y) ||
			!Number.isInteger(saved.dir) ||
			saved.dir < 0 ||
			saved.dir > 3 ||
			(saved.state !== undefined &&
				(saved.state === null || typeof saved.state !== "object" || Array.isArray(saved.state)))
		) {
			throw new Error("The backup contains invalid machine data.");
		}

		const key = `${saved.x},${saved.y}`;

		if (positions.has(key)) {
			throw new Error("The backup contains overlapping machines.");
		}

		positions.add(key);

		try {
			const tile = createTile(MACHINE_BY_ID[saved.def], saved.x, saved.y, saved.dir);

			tile.loadState(saved.state ?? {});
		} catch {
			throw new Error("A machine in this backup could not be loaded.");
		}
	}
}

export function importSave(text) {
	if (typeof text !== "string" || new Blob([text]).size > MAX_IMPORT_BYTES) {
		throw new Error("Choose a backup smaller than 10 MB.");
	}

	let backup;

	try {
		backup = JSON.parse(text);
	} catch {
		throw new Error("This file is not valid JSON.");
	}

	if (backup?.format !== "nucleosynth-backup" || backup.backupVersion !== 1) {
		throw new Error("Choose a Nucleosynth exported backup.");
	}

	validateImport(backup.data);

	const baseName = cleanName(backup.name);
	const library = readLibrary();

	let name = baseName;
	let number = 1;

	while (library.saves.some((save) => save.name === name)) {
		const suffix = ` (import ${number++})`;
		name = baseName.slice(0, 40 - suffix.length) + suffix;
	}

	const id = makeId();
	const now = Date.now();

	library.saves.push({
		id,
		name,
		createdAt: now,
		updatedAt: now,
		data: {
			...backup.data,
			tutorial: normalizeTutorialState(backup.data.tutorial),
		},
	});

	writeLibrary(library);

	return { id, name };
}
