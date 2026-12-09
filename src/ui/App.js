import { html, useEffect, useState } from "../../vendor/preact-htm.js";
import { MACHINES } from "../data/index.js";
import { ui, setTool } from "../state.js";
import { settings, formatMoney } from "../settings.js";
import { useStore } from "./useStore.js";
import { SourceMenu } from "./SourceMenu.js";
import { SplitterMenu } from "./SplitterMenu.js";
import { FuserMenu } from "./FuserMenu.js";
import { ReactorMenu } from "./ReactorMenu.js";
import { MainMenu } from "./MainMenu.js";
import { TutorialPanel } from "./TutorialPanel.js";
import { replayTutorial } from "../tutorial.js";

const FOLDERS = [
	{ id: "transport", name: "Transport" },
	{ id: "machines", name: "Machines" },
];

function folderFor(machine) {
	return machine.id === "belt" || machine.id === "splitter" ? "transport" : "machines";
}

export function App({ world, onLoadSave, onNewGame, onMainMenu }) {
	const s = useStore(ui);
	const preferences = useStore(settings);
	const [openFolder, setOpenFolder] = useState(null);
	const [saveError, setSaveError] = useState("");

	const isUnlocked = (machine, list) => machine.unlocked || list.includes(machine.id);

	const tools = MACHINES.filter((machine) => isUnlocked(machine, s.unlocked));

	function chooseTool(id) {
		setTool(id);
		setOpenFolder(null);
	}

	function leaveGame() {
		try {
			setSaveError("");
			onMainMenu();
			setOpenFolder(null);
		} catch (err) {
			console.error("Could not return to main menu:", err);
			setSaveError(
				err instanceof Error ? err.message : "Could not save your factory. Please try again.",
			);
		}
	}

	function replayFromMenu(id, lesson) {
		onLoadSave(id);
		replayTutorial(world, lesson);
	}

	useEffect(() => {
		const noFocus = (event) => {
			if (ui.get().screen !== "game") return;
			if (event.target.closest("button")) event.preventDefault();
		};

		const closeOutside = (event) => {
			if (!event.target.closest("#toolbar")) {
				setOpenFolder(null);
			}
		};

		const onKey = (event) => {
			if (ui.get().screen !== "game") return;

			if (event.key === "Escape") {
				event.preventDefault();
				if (!event.repeat) leaveGame();
				return;
			}

			if (
				["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName) ||
				event.target.isContentEditable
			) {
				return;
			}

			const key = event.key.toLowerCase();

			if (key === "r") {
				const current = ui.get();
				const placingMachine = MACHINES.some((machine) => machine.id === current.tool);

				if (placingMachine || event.shiftKey) {
					ui.set({ dir: (current.dir + 1) % 4 });
				} else {
					setTool("rotate");
					setOpenFolder(null);
				}

				return;
			}

			if (key === "q") {
				chooseTool("select");
				return;
			}

			if (key === "x") {
				chooseTool("erase");
				return;
			}

			const machine = MACHINES.find(
				(machine) => machine.key === key && isUnlocked(machine, ui.get().unlocked),
			);

			if (machine) chooseTool(machine.id);
		};

		window.addEventListener("mousedown", noFocus);
		window.addEventListener("pointerdown", closeOutside);
		window.addEventListener("keydown", onKey);

		return () => {
			window.removeEventListener("mousedown", noFocus);
			window.removeEventListener("pointerdown", closeOutside);
			window.removeEventListener("keydown", onKey);
		};
	}, [onMainMenu]);

	if (s.screen === "menu") {
		return html`
			<${MainMenu}
				onLoadSave=${onLoadSave}
				onNewGame=${onNewGame}
				onReplayTutorial=${replayFromMenu}
			/>
		`;
	}

	return html`
		<${TutorialPanel} world=${world} />

		<div id="toolbar">
			<div id="hud" title=${`$${Math.floor(s.money).toLocaleString("en-US")}`}>
				${formatMoney(s.money, preferences)}
			</div>

			<div class="toolbar-divider"></div>
			<div class="toolbar-label">Tools</div>

			<button class=${s.tool === "select" ? "active" : ""} onClick=${() => chooseTool("select")}>
				<span>Select</span>
				<span class="toolbar-key">Q</span>
			</button>

			<button class=${s.tool === "erase" ? "active" : ""} onClick=${() => chooseTool("erase")}>
				<span>Erase</span>
				<span class="toolbar-key">X</span>
			</button>

			<button
				class=${s.tool === "rotate" ? "active" : ""}
				onClick=${() => chooseTool("rotate")}
				title="Click a placed machine or belt to rotate it clockwise"
			>
				<span>Rotate ↻</span>
				<span class="toolbar-key">R</span>
			</button>

			<div class="toolbar-divider"></div>
			<div class="toolbar-label">Build</div>

			${FOLDERS.map((folder) => {
				const items = tools.filter((machine) => folderFor(machine) === folder.id);

				if (!items.length) return null;

				const isOpen = openFolder === folder.id;
				const hasSelectedTool = items.some((machine) => machine.id === s.tool);

				return html`
					<div class="toolbar-folder" key=${folder.id}>
						<button
							class=${["folder-toggle", hasSelectedTool ? "active" : "", isOpen ? "open" : ""]
								.filter(Boolean)
								.join(" ")}
							aria-expanded=${isOpen}
							onClick=${() => setOpenFolder(isOpen ? null : folder.id)}
						>
							<span>${folder.name}</span>
							<span class="folder-arrow"> ${isOpen ? "▾" : "▸"} </span>
						</button>

						${isOpen &&
						html`
							<div class="toolbar-folder-panel">
								<div class="toolbar-label">${folder.name}</div>

								${items.map(
									(machine) => html`
										<button
											key=${machine.id}
											class=${s.tool === machine.id ? "active" : ""}
											onClick=${() => chooseTool(machine.id)}
										>
											<span class="machine-button-name">
												<span class="toolbar-key"> ${machine.key.toUpperCase()} </span>
												${machine.name}
											</span>

											${machine.cost > 0 && html`<small>$${machine.cost}</small>`}
										</button>
									`,
								)}
							</div>
						`}
					</div>
				`;
			})}

			<div class="toolbar-divider"></div>

			<button
				class="toolbar-main-menu"
				onClick=${leaveGame}
				title="Save your factory and return to the main menu"
			>
				<span>Main Menu</span>
				<span class="toolbar-key">Esc</span>
			</button>
		</div>

		${saveError &&
		html`
			<div id="game-save-error" role="alert">
				<strong>Could not save</strong>
				<p>${saveError}</p>
				<div class="game-save-error-actions">
					<button onClick=${leaveGame}>Retry</button>
					<button onClick=${() => setSaveError("")}>Dismiss</button>
				</div>
			</div>
		`}
		${s.selected?.type === "splitter" ?
			html`<${SplitterMenu} world=${world} selected=${s.selected} />`
		: s.selected?.type === "fuser" ? html`<${FuserMenu} world=${world} selected=${s.selected} />`
		: s.selected?.type === "reactor" ?
			html`<${ReactorMenu} world=${world} selected=${s.selected} />`
		:	s.selected && html`<${SourceMenu} world=${world} selected=${s.selected} />`}
	`;
}
