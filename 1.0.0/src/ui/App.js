import { html, useEffect } from "../../vendor/preact-htm.js";
import { MACHINES } from "../data/index.js";
import { ui, setTool } from "../state.js";
import { useStore } from "./useStore.js";
import { SourceMenu } from "./SourceMenu.js";
import { SplitterMenu } from "./SplitterMenu.js";
import { FuserMenu } from "./FuserMenu.js";

const ARROWS = ["→", "↓", "←", "↑"];

export function App({ world }) {
	const s = useStore(ui);
	const isUnlocked = (m, list) => m.unlocked || list.includes(m.id);
	const tools = MACHINES.filter((m) => isUnlocked(m, s.unlocked));

	useEffect(() => {
		const noFocus = (e) => {
			if (e.target.closest("button")) e.preventDefault();
		};
		window.addEventListener("mousedown", noFocus);

		const onKey = (e) => {
			if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
			if (e.key === "Escape") return ui.set({ selected: null });

			const k = e.key.toLowerCase();
			if (k === "r") return ui.set({ dir: (ui.get().dir + 1) % 4 });
			if (k === "q") return setTool("select");
			if (k === "x") return setTool("erase");

			const m = MACHINES.find((m) => m.key === k && isUnlocked(m, ui.get().unlocked));
			if (m) setTool(m.id);
		};
		window.addEventListener("keydown", onKey);

		return () => {
			window.removeEventListener("mousedown", noFocus);
			window.removeEventListener("keydown", onKey);
		};
	}, []);

	return html`
		<div id="hud">$${Math.floor(s.money)}</div>

		<div id="toolbar">
			<button class=${s.tool === "select" ? "active" : ""} onClick=${() => setTool("select")}>
				Q Select
			</button>

			${tools.map(
				(m) => html`
					<button
						key=${m.id}
						class=${s.tool === m.id ? "active" : ""}
						onClick=${() => setTool(m.id)}
					>
						${m.key.toUpperCase()} ${m.name} ${m.cost > 0 && html`<small>$${m.cost}</small>`}
					</button>
				`,
			)}

			<button class=${s.tool === "erase" ? "active" : ""} onClick=${() => setTool("erase")}>
				X Erase
			</button>

			<button onClick=${() => ui.set({ dir: (s.dir + 1) % 4 })}>R Rotate ${ARROWS[s.dir]}</button>
		</div>

		${s.selected?.type === "splitter" ?
			html`<${SplitterMenu} world=${world} selected=${s.selected} />`
		: s.selected?.type === "fuser" ? html`<${FuserMenu} world=${world} selected=${s.selected} />`
		: s.selected && html`<${SourceMenu} world=${world} selected=${s.selected} />`}
	`;
}
