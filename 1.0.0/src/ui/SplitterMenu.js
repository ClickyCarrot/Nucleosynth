import { html } from "../../vendor/preact-htm.js";
import { ui } from "../state.js";

const ARROWS = ["→", "↓", "←", "↑"];
const OUTPUTS = [
	{ index: 0, label: "Front" },
	{ index: 1, label: "Right" },
	{ index: 2, label: "Left" },
];

export function SplitterMenu({ world, selected }) {
	const tile = world.get(selected.x, selected.y);
	if (!tile || !tile.weights) return null;

	const total = tile.weights.reduce((a, b) => a + b, 0);
	const share = (o) => (total ? Math.round((tile.weights[o] / total) * 100) + "%" : "-");

	const change = (o, delta) => {
		tile.setWeight(o, tile.weights[o] + delta);
		ui.set({ selected: { ...selected, rev: (selected.rev ?? 0) + 1 } });
	};

	return html`
		<div id="panel">
			<h3>Splitter outputs</h3>

			<div class="weights">
				${OUTPUTS.map(
					({ index, label }) => html`
						<div class="weight-col" key=${index}>
							<div class="weight-label">${label} ${ARROWS[tile.outDir(index)]}</div>
							<button onClick=${() => change(index, 1)}>▲</button>
							<div class="weight-value">${tile.weights[index]}</div>
							<button onClick=${() => change(index, -1)}>▼</button>
							<div class="weight-share">${share(index)}</div>
						</div>
					`,
				)}
			</div>

			<button class="close" onClick=${() => ui.set({ selected: null })}>Close (Esc)</button>
		</div>
	`;
}
