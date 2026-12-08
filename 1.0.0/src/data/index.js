async function loadJSON(name) {
	// Resolved relative to this file, so it also works in a subfolder
	const url = new URL(`./${name}.json`, import.meta.url);
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Could not load ${name}.json (${res.status})`);
	return res.json();
}

const [items, machines, elements] = await Promise.all([
	loadJSON("items"),
	loadJSON("machines"),
	loadJSON("elements"),
]);

// Everything that can sit on a belt lives in ITEMS, so the renderer, menus and Depot can treat
// it all the same way. `category` tells them apart: "particle" or "element".
export const ITEMS = {};
for (const [id, item] of Object.entries(items)) {
	ITEMS[id] = { ...item, category: "particle" };
}
for (const [id, el] of Object.entries(elements)) {
	ITEMS[id] = { ...el, category: "element" };
}

// Just the elements, for the Fuser: ELEMENTS.helium.inputs is { proton: 2, neutron: 2 }
export const ELEMENTS = Object.fromEntries(Object.keys(elements).map((id) => [id, ITEMS[id]]));

export const MACHINES = machines;
export const MACHINE_BY_ID = Object.fromEntries(machines.map((m) => [m.id, m]));

// Catches typos in the JSON at startup instead of breaking the game quietly
function validate() {
	const reserved = new Set(["q", "r", "x"]); // Select, Rotate, Erase
	const keys = new Set();

	for (const m of MACHINES) {
		if (m.type === "fuser" && m.params?.recipe && !ELEMENTS[m.params.recipe]) {
			throw new Error(`machines.json: "${m.id}" uses unknown element "${m.params.recipe}"`);
		}
		if (m.key) {
			if (reserved.has(m.key)) throw new Error(`machines.json: hotkey "${m.key}" is reserved`);
			if (keys.has(m.key)) throw new Error(`machines.json: duplicate hotkey "${m.key}"`);
			keys.add(m.key);
		}
		if (m.type === "source" && !ITEMS[m.params?.kind]) {
			throw new Error(`machines.json: "${m.id}" uses unknown item "${m.params?.kind}"`);
		}
	}

	for (const [id, el] of Object.entries(elements)) {
		if (items[id]) throw new Error(`elements.json: "${id}" clashes with a particle in items.json`);
		if (!el.inputs || Object.keys(el.inputs).length === 0) {
			throw new Error(`elements.json: "${id}" has no inputs`);
		}
		if (typeof el.fuseTime !== "number" || el.fuseTime <= 0) {
			throw new Error(`elements.json: "${id}" needs a fuseTime greater than 0`);
		}
		// The Fuser has three input sides, so a recipe can use at most three particle types
		if (Object.keys(el.inputs).length > 3) {
			throw new Error(`elements.json: "${id}" uses more than 3 particle types`);
		}
		for (const [kind, n] of Object.entries(el.inputs)) {
			if (ITEMS[kind]?.category !== "particle") {
				throw new Error(`elements.json: "${id}" needs "${kind}", which is not a particle`);
			}
			if (!Number.isInteger(n) || n < 1) {
				throw new Error(`elements.json: "${id}" needs an invalid amount of "${kind}"`);
			}
		}
	}
}
validate();
