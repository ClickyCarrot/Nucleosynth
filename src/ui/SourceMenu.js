import { html } from "../../vendor/preact-htm.js";
import { ITEMS } from "../data/index.js";
import { ui } from "../state.js";

export function SourceMenu({ world, selected }) {
	const tile = world.get(selected.x, selected.y);
	const craftTime = tile && tile.rate > 0 ? `${Number((1 / tile.rate).toFixed(2))}s` : "Stopped";
	const choose = (kind) => {
		const tile = world.get(selected.x, selected.y);
		if (tile) tile.setKind(kind);
		ui.set({ selected: { ...selected, kind } });
	};

	// Emitters only make particles. Items with no category count as particles,
	// so this works with your current items.json.
	const particles = Object.entries(ITEMS).filter(
		([, item]) => (item.category ?? "particle") === "particle",
	);

	return html`
		<div id="panel">
			<h3>Emitter output</h3>

			${particles.map(
				([id, item]) => html`
					<button
						key=${id}
						class=${selected.kind === id ? "active" : ""}
						onClick=${() => choose(id)}
					>
						<span class="dot" style=${"background:" + item.color}></span>
						${item.name}
						<small>
							<br />
							$${item.value ?? 0}<br />${craftTime}
						</small>
					</button>
				`,
			)}

			<button class="close" onClick=${() => ui.set({ selected: null })}>Close (Esc)</button>
		</div>
	`;
}
