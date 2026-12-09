import { html, useEffect } from "../../vendor/preact-htm.js";
import { ITEMS, COMPOUNDS } from "../data/index.js";
import { ui } from "../state.js";

// "2 Hydrogen + 1 Oxygen"
const recipeText = (inputs) =>
	Object.entries(inputs)
		.map(([kind, n]) => `${n} ${ITEMS[kind].name}`)
		.join(" + ");

export function ReactorMenu({ world, selected }) {
	const tile = world.get(selected.x, selected.y);

	// The buffers change every tick but the UI store doesn't, so refresh the menu a few
	// times a second to keep the buffer readout live.
	useEffect(() => {
		const timer = setInterval(() => {
			const cur = ui.get().selected;
			if (cur) ui.set({ selected: { ...cur } });
		}, 250);
		return () => clearInterval(timer);
	}, []);

	if (!tile || typeof tile.setRecipe !== "function") return null;

	const recipe = COMPOUNDS[tile.recipe];

	const choose = (id) => {
		tile.setRecipe(id);
		ui.set({ selected: { ...selected } });
	};

	const status =
		!recipe ? "No recipe selected"
		: tile.output ? "Output blocked"
		: tile.crafting !== null ? "Reacting..."
		: "Waiting for elements";

	return html`
		<div id="panel">
			<h3>Reactor recipe</h3>

			${Object.entries(COMPOUNDS).map(
				([id, c]) => html`
					<button key=${id} class=${tile.recipe === id ? "active" : ""} onClick=${() => choose(id)}>
						<span class="dot octagon" style=${"background:" + c.color}></span>
						${c.name}
						<small
							><br />
							${recipeText(c.inputs)} <br />
							$${ITEMS[id]?.value ?? 0}<br />${c.fuseTime}s</small
						>
					</button>
				`,
			)}
			${recipe &&
			html`
				<h3>Buffer</h3>
				${Object.entries(recipe.inputs).map(
					([kind, need]) => html`
						<div key=${kind}>
							${ITEMS[kind].name}: ${tile.buffer[kind] ?? 0} / ${tile.capacity(need)}
						</div>
					`,
				)}
				<div>${status}</div>
			`}

			<button class="close" onClick=${() => ui.set({ selected: null })}>Close (Esc)</button>
		</div>
	`;
}
