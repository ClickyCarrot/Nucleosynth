import { html, useEffect } from "../../vendor/preact-htm.js";
import { ITEMS, ELEMENTS } from "../data/index.js";
import { ui } from "../state.js";

// "2 Proton + 2 Neutron". Names are used because the particle symbols (+, 0, −) don't read well in a sum.
const recipeText = (inputs) =>
	Object.entries(inputs)
		.map(([kind, n]) => `${n} ${ITEMS[kind].name}`)
		.join(" + ");

export function FuserMenu({ world, selected }) {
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

	const recipe = ELEMENTS[tile.recipe];

	const choose = (id) => {
		tile.setRecipe(id);
		ui.set({ selected: { ...selected } });
	};

	const status =
		!recipe ? "No recipe selected"
		: tile.output ? "Output blocked"
		: tile.crafting !== null ? "Fusing..."
		: "Waiting for particles";

	return html`
		<div id="panel">
			<h3>Fuser recipe</h3>

			${Object.entries(ELEMENTS).map(
				([id, el]) => html`
					<button key=${id} class=${tile.recipe === id ? "active" : ""} onClick=${() => choose(id)}>
						<span class="dot diamond" style=${"background:" + el.color}></span>
						${el.name}
						<small
							><br />
							${recipeText(el.inputs)} <br />
							$${ITEMS[id]?.value ?? 0}<br />${el.fuseTime}s</small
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
