import { ITEMS, ELEMENTS, COMPOUNDS } from "./data/index.js";

const DIRECTIONS = [
	{ x: 1, y: 0 },
	{ x: 0, y: 1 },
	{ x: -1, y: 0 },
	{ x: 0, y: -1 },
];

const BASIC_STEP_COUNT = 7;
const REACTOR_STEP_COUNT = 4;

export function createTutorialState(enabled = true) {
	return {
		version: 1,
		enabled: Boolean(enabled),
		active: enabled ? "basics" : null,

		basicsStep: 0,
		basicsDone: false,

		reactorStep: 0,
		reactorDone: false,
		reactorSeen: false,

		sold: {},
		baseline: {},
	};
}

function normalizeCounts(value) {
	const result = {};

	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return result;
	}

	for (const [kind, count] of Object.entries(value)) {
		if (Object.hasOwn(ITEMS, kind) && Number.isSafeInteger(count) && count >= 0) {
			result[kind] = count;
		}
	}

	return result;
}

function normalizeStep(value, maximum) {
	if (!Number.isInteger(value)) return 0;
	return Math.max(0, Math.min(value, maximum));
}

export function normalizeTutorialState(value) {
	// Saves created before tutorials were added start with guidance disabled.
	const result = createTutorialState(false);

	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return result;
	}

	result.enabled = value.enabled === true;

	result.basicsStep = normalizeStep(value.basicsStep, BASIC_STEP_COUNT);
	result.reactorStep = normalizeStep(value.reactorStep, REACTOR_STEP_COUNT);

	result.basicsDone = value.basicsDone === true || result.basicsStep === BASIC_STEP_COUNT;

	result.reactorDone = value.reactorDone === true || result.reactorStep === REACTOR_STEP_COUNT;

	result.reactorSeen = value.reactorSeen === true;

	result.sold = normalizeCounts(value.sold);
	result.baseline = normalizeCounts(value.baseline);

	if (value.active === "basics" && !result.basicsDone) {
		result.active = "basics";
	} else if (value.active === "reactor" && !result.reactorDone) {
		result.active = "reactor";
	}

	return result;
}

function getState(world) {
	if (!world.tutorial) {
		world.tutorial = createTutorialState(false);
	}

	return world.tutorial;
}

function machines(world, defId) {
	return [...world.tiles.values()].filter((tile) => tile.defId === defId);
}

function recipeFor(tile) {
	if (tile.defId === "fuser") return ELEMENTS[tile.recipe];
	if (tile.defId === "reactor") return COMPOUNDS[tile.recipe];
	return null;
}

function incomingSide(from, to) {
	const dx = from.x - to.x;
	const dy = from.y - to.y;

	return DIRECTIONS.findIndex((direction) => direction.x === dx && direction.y === dy);
}

// Checks the permanent layout rather than temporary buffer congestion.
function acceptsLayoutInput(tile, kind, from) {
	const side = incomingSide(from, tile);
	if (side < 0) return false;

	if (tile.defId === "belt") {
		return side !== tile.dir;
	}

	if (tile.defId === "splitter") {
		return side === (tile.dir + 2) % 4;
	}

	if (tile.defId === "seller") {
		return true;
	}

	if (tile.defId === "fuser" || tile.defId === "reactor") {
		return side !== tile.dir && Boolean(recipeFor(tile)?.inputs?.[kind]);
	}

	return false;
}

function allowedOutput(tile, directionIndex) {
	if (tile.defId !== "splitter") {
		return directionIndex === tile.dir;
	}

	const relative = (directionIndex - tile.dir + 4) % 4;
	const outputIndex =
		relative === 0 ? 0
		: relative === 1 ? 1
		: relative === 3 ? 2
		: -1;

	return outputIndex >= 0 && tile.weights[outputIndex] > 0;
}

// Follow transport tiles without crossing through another crafting machine.
// A Fuser transforms its input; it does not pass that input straight through.
function reaches(world, start, kind, goal) {
	const queue = [start];
	const visited = new Set([start]);
	let index = 0;

	while (index < queue.length) {
		const tile = queue[index++];

		for (let directionIndex = 0; directionIndex < 4; directionIndex++) {
			if (!allowedOutput(tile, directionIndex)) continue;

			const direction = DIRECTIONS[directionIndex];
			const next = world.get(tile.x + direction.x, tile.y + direction.y);

			if (!next || visited.has(next)) continue;
			if (!tile.feeds(next.x, next.y)) continue;
			if (!acceptsLayoutInput(next, kind, tile)) continue;

			if (goal(next)) return true;

			if (next.defId === "belt" || next.defId === "splitter") {
				visited.add(next);
				queue.push(next);
			}
		}
	}

	return false;
}

function snapshotSales(tutorial) {
	tutorial.baseline = { ...tutorial.sold };
}

function soldSinceStepStarted(tutorial, kind) {
	return (tutorial.sold[kind] ?? 0) > (tutorial.baseline[kind] ?? 0);
}

export function recordTutorialSale(world, kind) {
	const tutorial = getState(world);

	if (!Object.hasOwn(ITEMS, kind)) return;

	const count = tutorial.sold[kind] ?? 0;

	if (count < Number.MAX_SAFE_INTEGER) {
		tutorial.sold[kind] = count + 1;
	}
}

function finishStep(tutorial, lesson) {
	const stepKey = lesson === "basics" ? "basicsStep" : "reactorStep";
	const doneKey = lesson === "basics" ? "basicsDone" : "reactorDone";
	const maximum = lesson === "basics" ? BASIC_STEP_COUNT : REACTOR_STEP_COUNT;

	tutorial[stepKey]++;
	snapshotSales(tutorial);

	if (tutorial[stepKey] >= maximum) {
		tutorial[doneKey] = true;
		tutorial.active = null;
	}
}

function beginPendingLesson(world, tutorial) {
	if (tutorial.active) return;

	if (!tutorial.basicsDone) {
		tutorial.active = "basics";
		snapshotSales(tutorial);
		return;
	}

	if (tutorial.reactorSeen && !tutorial.reactorDone && machines(world, "reactor").length > 0) {
		tutorial.active = "reactor";
		snapshotSales(tutorial);
	}
}

function basicsStepComplete(world, tutorial) {
	const emitters = machines(world, "source");
	const hydrogenFusers = machines(world, "fuser").filter((tile) => tile.recipe === "hydrogen");

	switch (tutorial.basicsStep) {
		case 0:
			return emitters.length > 0;

		case 1:
			return emitters.some((emitter) => {
				const direction = DIRECTIONS[emitter.dir];
				const next = world.get(emitter.x + direction.x, emitter.y + direction.y);

				return next?.defId === "belt" && acceptsLayoutInput(next, emitter.kind, emitter);
			});

		case 2:
			return emitters.some((emitter) =>
				reaches(world, emitter, emitter.kind, (tile) => tile.defId === "seller"),
			);

		case 3:
			return Object.keys(tutorial.sold).some(
				(kind) =>
					!Object.hasOwn(ELEMENTS, kind) &&
					!Object.hasOwn(COMPOUNDS, kind) &&
					soldSinceStepStarted(tutorial, kind),
			);

		case 4:
			return hydrogenFusers.length > 0;

		case 5: {
			const ingredients = Object.keys(ELEMENTS.hydrogen?.inputs ?? {});
			if (!ingredients.length) return false;

			return hydrogenFusers.some(
				(fuser) =>
					ingredients.every((kind) =>
						emitters.some(
							(emitter) =>
								emitter.kind === kind && reaches(world, emitter, kind, (tile) => tile === fuser),
						),
					) && reaches(world, fuser, "hydrogen", (tile) => tile.defId === "seller"),
			);
		}

		case 6:
			return soldSinceStepStarted(tutorial, "hydrogen");

		default:
			return false;
	}
}

function reactorStepComplete(world, tutorial) {
	const waterReactors = machines(world, "reactor").filter((tile) => tile.recipe === "water");
	const fusers = machines(world, "fuser");

	switch (tutorial.reactorStep) {
		case 0:
			return waterReactors.length > 0;

		case 1: {
			const ingredients = Object.keys(COMPOUNDS.water?.inputs ?? {});
			if (!ingredients.length) return false;

			return waterReactors.some((reactor) =>
				ingredients.every((kind) =>
					fusers.some(
						(fuser) =>
							fuser.recipe === kind && reaches(world, fuser, kind, (tile) => tile === reactor),
					),
				),
			);
		}

		case 2:
			return waterReactors.some((reactor) =>
				reaches(world, reactor, "water", (tile) => tile.defId === "seller"),
			);

		case 3:
			return soldSinceStepStarted(tutorial, "water");

		default:
			return false;
	}
}

// Call after world.tick(). Checks are throttled using simulation time,
// avoiding a full factory traversal on every simulation tick.
const updateTimers = new WeakMap();

export function updateTutorial(world, dt = 0) {
	const tutorial = getState(world);

	if (!tutorial.enabled) return;

	const elapsed = (updateTimers.get(world) ?? 0) + dt;

	if (dt > 0 && elapsed < 0.2) {
		updateTimers.set(world, elapsed);
		return;
	}

	updateTimers.set(world, 0);

	if (machines(world, "reactor").length > 0) {
		tutorial.reactorSeen = true;
	}

	beginPendingLesson(world, tutorial);

	const lesson = tutorial.active;
	if (!lesson) return;

	const complete =
		lesson === "basics" ?
			basicsStepComplete(world, tutorial)
		:	reactorStepComplete(world, tutorial);

	if (complete) finishStep(tutorial, lesson);
}

export function setTutorialEnabled(world, enabled) {
	const tutorial = getState(world);
	tutorial.enabled = Boolean(enabled);

	// Re-enabling resumes the current lesson rather than resetting it.
	if (tutorial.enabled) {
		updateTutorial(world);
	}
}

export function skipTutorial(world) {
	const tutorial = getState(world);
	const lesson = tutorial.active;

	if (!lesson) return;

	if (lesson === "basics") {
		tutorial.basicsDone = true;
		tutorial.basicsStep = BASIC_STEP_COUNT;
	} else {
		tutorial.reactorDone = true;
		tutorial.reactorStep = REACTOR_STEP_COUNT;
	}

	tutorial.active = null;
	snapshotSales(tutorial);

	// Skipping a lesson does not disable tutorials.
}

export function replayTutorial(world, lesson) {
	if (lesson !== "basics" && lesson !== "reactor") return;

	const tutorial = getState(world);

	tutorial.enabled = true;
	tutorial.active = lesson;

	if (lesson === "basics") {
		tutorial.basicsStep = 0;
		tutorial.basicsDone = false;
	} else {
		tutorial.reactorStep = 0;
		tutorial.reactorDone = false;
	}

	snapshotSales(tutorial);
	updateTimers.set(world, 0);
}

function ingredientText(recipe) {
	return Object.entries(recipe?.inputs ?? {})
		.map(([kind, quantity]) => `${quantity} ${ITEMS[kind]?.name ?? kind}`)
		.join(" + ");
}

function basicSteps() {
	return [
		{
			title: "Place an Emitter",
			text:
				"Choose Emitter from Machines and place it on an empty tile. " +
				"Its nozzle marks the output direction. Press R while building to turn it.",
			tool: "source",
		},
		{
			title: "Connect a Belt",
			text:
				"Choose Belt from Transport. Place it directly in front of the Emitter, " +
				"with its arrow pointing away from the nozzle. Drag to extend the line.",
			tool: "belt",
		},
		{
			title: "Add a Depot",
			text:
				"Choose Depot from Machines. Connect the Emitter to it using Belts. " +
				"Follow the arrows: they must lead toward the Depot.",
			tool: "seller",
		},
		{
			title: "Sell your first particle",
			text:
				"Keep the line running until a new particle reaches a Depot. " +
				"The sale earns money and completes this step.",
			tool: null,
		},
		{
			title: "Choose Hydrogen",
			text:
				"Place a Fuser, then select it and choose Hydrogen. " +
				`Its recipe requires ${ingredientText(ELEMENTS.hydrogen)}.`,
			tool: "fuser",
		},
		{
			title: "Build an element line",
			text:
				`Supply ${ingredientText(ELEMENTS.hydrogen)} from Emitters to a ` +
				"Hydrogen Fuser's back or sides. Connect that same Fuser's " +
				"front output nozzle to a Depot.",
			tool: "belt",
		},
		{
			title: "Sell Hydrogen",
			text:
				"Wait for a new Hydrogen sale. If production stops, check the " +
				"ingredient supply, selected recipe, and output Belt directions.",
			tool: null,
		},
	];
}

function reactorSteps() {
	return [
		{
			title: "Choose Water",
			text:
				"Place or select a Reactor, then choose Water. " +
				`Each batch uses ${ingredientText(COMPOUNDS.water)}. ` +
				"Reactors consume elements, not raw particles.",
			tool: "reactor",
		},
		{
			title: "Supply both elements",
			text:
				"Connect Hydrogen and Oxygen Fuser outputs to the same Water Reactor's " +
				"back or sides, never its front nozzle. " +
				`Hydrogen needs ${ingredientText(ELEMENTS.hydrogen)}; ` +
				`Oxygen needs ${ingredientText(ELEMENTS.oxygen)}. ` +
				"Keep both Fusers supplied.",
			tool: "belt",
		},
		{
			title: "Connect the compound output",
			text:
				"Connect the Water Reactor's front nozzle to a Depot. " +
				"The Reactor collects the required quantities before starting each batch.",
			tool: "seller",
		},
		{
			title: "Sell Water",
			text:
				"Wait for a new Water sale. If the Reactor is waiting for ingredients, " +
				"check both Fusers and their particle supplies. " +
				`Water takes ${COMPOUNDS.water.fuseTime} seconds to react and sells for ` +
				`$${COMPOUNDS.water.value}.`,
			tool: null,
		},
	];
}

export function getTutorialView(world) {
	const tutorial = getState(world);
	const lesson = tutorial.active;

	const steps = lesson === "reactor" ? reactorSteps() : basicSteps();

	const index = lesson === "reactor" ? tutorial.reactorStep : tutorial.basicsStep;

	return {
		enabled: tutorial.enabled,
		lesson,
		index,
		total: steps.length,

		step: tutorial.enabled && lesson ? (steps[index] ?? null) : null,

		basicsDone: tutorial.basicsDone,
		reactorDone: tutorial.reactorDone,
	};
}
