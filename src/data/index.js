async function loadJSON(name) {
	// Resolved relative to this file, so it also works in a subfolder
	const url = new URL(`./${name}.json`, import.meta.url);
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Could not load ${name}.json (${res.status})`);
	return res.json();
}

const [items, machines, elements, compounds] = await Promise.all([
	loadJSON("items"),
	loadJSON("machines"),
	loadJSON("elements"),
	loadJSON("compounds"),
]);

// Everything that can sit on a belt lives in ITEMS, so the renderer, menus and Depot can treat
// it all the same way. `category` tells them apart: "particle", "element" or "compound".
export const ITEMS = {};
for (const [id, item] of Object.entries(items)) {
	ITEMS[id] = { ...item, category: "particle" };
}
for (const [id, el] of Object.entries(elements)) {
	ITEMS[id] = { ...el, category: "element" };
}
for (const [id, c] of Object.entries(compounds)) {
	ITEMS[id] = { ...c, category: "compound" };
}

// Just the elements, for the Fuser: ELEMENTS.helium.inputs is { proton: 2, neutron: 2 }
export const ELEMENTS = Object.fromEntries(Object.keys(elements).map((id) => [id, ITEMS[id]]));

// Just the compounds, for the Reactor: COMPOUNDS.water.inputs is { hydrogen: 2, oxygen: 1 }
export const COMPOUNDS = Object.fromEntries(Object.keys(compounds).map((id) => [id, ITEMS[id]]));

export const MACHINES = machines;
export const MACHINE_BY_ID = Object.fromEntries(machines.map((m) => [m.id, m]));

// Checks every recipe in one file. `inputCategory` is what its ingredients must be.
function validateRecipes(file, table, inputCategory, otherFiles) {
	for (const [id, r] of Object.entries(table)) {
		for (const [otherName, other] of otherFiles) {
			if (other[id])
				throw new Error(`${file}.json: "${id}" clashes with an id in ${otherName}.json`);
		}
		if (!r.inputs || Object.keys(r.inputs).length === 0) {
			throw new Error(`${file}.json: "${id}" has no inputs`);
		}
		if (typeof r.fuseTime !== "number" || r.fuseTime <= 0) {
			throw new Error(`${file}.json: "${id}" needs a fuseTime greater than 0`);
		}
		// Fuser and Reactor both have three input sides, so a recipe can use at most three types
		if (Object.keys(r.inputs).length > 3) {
			throw new Error(`${file}.json: "${id}" uses more than 3 ingredient types`);
		}
		for (const [kind, n] of Object.entries(r.inputs)) {
			if (ITEMS[kind]?.category !== inputCategory) {
				throw new Error(`${file}.json: "${id}" needs "${kind}", which is not a ${inputCategory}`);
			}
			if (!Number.isInteger(n) || n < 1) {
				throw new Error(`${file}.json: "${id}" needs an invalid amount of "${kind}"`);
			}
		}
	}
}

// Catches typos in the JSON at startup instead of breaking the game quietly
function validate() {
	const reserved = new Set(["q", "r", "x"]); // Select, Rotate, Erase
	const keys = new Set();

	for (const m of MACHINES) {
		if (m.type === "fuser" && m.params?.recipe && !ELEMENTS[m.params.recipe]) {
			throw new Error(`machines.json: "${m.id}" uses unknown element "${m.params.recipe}"`);
		}
		if (m.type === "reactor" && m.params?.recipe && !COMPOUNDS[m.params.recipe]) {
			throw new Error(`machines.json: "${m.id}" uses unknown compound "${m.params.recipe}"`);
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

	validateRecipes("elements", elements, "particle", [["items", items]]);
	validateRecipes("compounds", compounds, "element", [
		["items", items],
		["elements", elements],
	]);
}
validate();
