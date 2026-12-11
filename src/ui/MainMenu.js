import { html, useEffect, useState } from "../../vendor/preact-htm.js";

import {
	listSaves,
	getContinueSave,
	renameSave,
	deleteSave,
	exportSave,
	importSave,
	MAX_IMPORT_BYTES,
} from "../core/save.js";

import { settings, updateSettings, resetSettings, formatMoney, GAME_VERSION } from "../settings.js";

import { ui } from "../state.js";
import { useStore } from "./useStore.js";

function AnimatedLogo() {
	return html`
		<div class="menu-atom" aria-hidden="true">
			<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 80 80">
				<rect class="atom-tile" width="64" height="64" rx="20" fill="#12151c" />

				<circle
					class="atom-ring"
					cx="32"
					cy="32"
					r="26"
					fill="none"
					stroke="#f0be46"
					stroke-width="3"
				/>

				<g class="atom-nucleus" stroke="#12151c" stroke-width="2">
					<circle cx="26" cy="26" r="10" fill="#ff5555" />
					<circle cx="38" cy="26" r="10" fill="#aaaaaa" />
					<circle cx="26" cy="38" r="10" fill="#aaaaaa" />
					<circle cx="38" cy="38" r="10" fill="#ff5555" />
				</g>

				<g class="atom-electron-orbit">
					<circle cx="50.4" cy="13.6" r="4.5" fill="#12151c" />
					<circle class="atom-electron-fill" cx="50.4" cy="13.6" r="3.5" fill="#55aaff" />
				</g>
			</svg>
		</div>
	`;
}

export function MainMenu({ onLoadSave, onNewGame, onReplayTutorial }) {
	const preferences = useStore(settings);

	const [page, setPage] = useState("home");
	const [saves, setSaves] = useState([]);
	const [continueSave, setContinueSave] = useState(null);
	const [name, setName] = useState("");
	const [tutorialsEnabled, setTutorialsEnabled] = useState(true);
	const [renaming, setRenaming] = useState(null);
	const [renameText, setRenameText] = useState("");
	const [deleting, setDeleting] = useState(null);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [importing, setImporting] = useState(false);
	const [savedNotice, setSavedNotice] = useState(() => Boolean(ui.get().menuSavedAt));

	function refresh() {
		try {
			setSaves(listSaves());
			setContinueSave(getContinueSave());
		} catch (err) {
			setError(err.message);
		}
	}

	useEffect(() => {
		refresh();

		if (ui.get().menuSavedAt) {
			ui.set({ menuSavedAt: null });

			const timer = setTimeout(() => setSavedNotice(false), 3000);

			return () => clearTimeout(timer);
		}
	}, []);

	function navigate(next) {
		setError("");
		setNotice("");
		setRenaming(null);
		setDeleting(null);
		setPage(next);
		refresh();
	}

	useEffect(() => {
		function onEscape(event) {
			if (event.key !== "Escape") return;

			event.preventDefault();
			if (event.repeat) return;

			if (renaming !== null) {
				setRenaming(null);
			} else if (deleting !== null) {
				setDeleting(null);
			} else if (page !== "home") {
				navigate("home");
			}
		}

		window.addEventListener("keydown", onEscape);

		return () => window.removeEventListener("keydown", onEscape);
	}, [page, renaming, deleting]);

	function load(id) {
		try {
			setError("");
			onLoadSave(id);
		} catch (err) {
			setError(err.message);
		}
	}

	function create(event) {
		event.preventDefault();

		try {
			setError("");
			onNewGame(name, tutorialsEnabled);
		} catch (err) {
			setError(err.message);
		}
	}

	function replay(lesson) {
		if (!continueSave || typeof onReplayTutorial !== "function") {
			return;
		}

		try {
			setError("");
			onReplayTutorial(continueSave.id, lesson);
		} catch (err) {
			setError(err.message);
		}
	}

	function rename(event, id) {
		event.preventDefault();

		try {
			renameSave(id, renameText);
			setRenaming(null);
			setError("");
			refresh();
		} catch (err) {
			setError(err.message);
		}
	}

	function remove(id) {
		try {
			deleteSave(id);
			setDeleting(null);
			setError("");
			refresh();
		} catch (err) {
			setError(err.message);
		}
	}

	function download(id) {
		try {
			setError("");
			setNotice("");
			exportSave(id);
			setNotice("Backup download requested.");
		} catch (err) {
			setError(err.message);
		}
	}

	async function upload(event) {
		const input = event.target;
		const file = input.files?.[0];

		if (!file) return;

		setImporting(true);
		setError("");
		setNotice("");

		try {
			if (file.size > MAX_IMPORT_BYTES) {
				throw new Error("Choose a backup smaller than 10 MB.");
			}

			const result = importSave(await file.text());

			refresh();
			setNotice(`Imported “${result.name}” as a separate save.`);
		} catch (err) {
			setError(err.message);
		} finally {
			input.value = "";
			setImporting(false);
		}
	}

	function changeSetting(patch) {
		try {
			updateSettings(patch);
			setError("");
		} catch {
			setError("Settings could not be saved to browser storage.");
		}
	}

	function restoreDefaults() {
		try {
			resetSettings();
			setError("");
			setNotice("Default settings restored.");
		} catch {
			setError("Settings could not be saved to browser storage.");
		}
	}

	const navigation = [
		["new", "New Game", "+"],
		["saves", "Saves", "≡"],
		["settings", "Settings", "⚙"],
		["help", "How to Play", "?"],
		["credits", "Credits", "☆"],
	];

	return html`
		<div
			id="main-menu"
			class=${`menu-page-${page}`}
			style=${`--menu-grid-opacity: ${preferences.gridOpacity};`}
		>
			<div class="menu-background" aria-hidden="true"></div>

			${savedNotice &&
			html`
				<div class="menu-saved-toast" role="status">
					<span aria-hidden="true">✓</span> Factory saved
				</div>
			`}
			${page === "home" ?
				html`
					<main class="menu-home-layout">
						<div class="menu-logo-stage">
							<${AnimatedLogo} />
							<h1 class="menu-game-title">Nucleosynth</h1>
						</div>

						<nav class="menu-home-buttons" aria-label="Main menu">
							<button
								class="menu-continue"
								disabled=${!continueSave}
								title=${continueSave ? `Continue ${continueSave.name}` : "No saved factory"}
								onClick=${() => {
									if (continueSave) {
										load(continueSave.id);
									}
								}}
							>
								<span class="menu-button-copy">
									<span>Continue</span>

									${continueSave &&
									html` <small class="menu-continue-name"> ${continueSave.name} </small> `}
								</span>

								<span class="menu-button-arrow" aria-hidden="true">↗</span>
							</button>

							${navigation.map(
								([next, label, arrow]) => html`
									<button key=${next} onClick=${() => navigate(next)}>
										<span>${label}</span>
										<span class="menu-button-arrow" aria-hidden="true">${arrow}</span>
									</button>
								`,
							)}
							${error && html` <div class="menu-error" role="alert">${error}</div> `}
						</nav>
					</main>
				`
			:	html`
					<div class="menu-subpage">
						<header class="menu-subpage-header">
							<button class="menu-back" onClick=${() => navigate("home")}>
								<span aria-hidden="true">←</span>
								Back
								<kbd>Esc</kbd>
							</button>

							<div class="menu-mini-logo">
								<${AnimatedLogo} />
							</div>
						</header>

						${page === "new" &&
						html`
							<main class="menu-create-layout">
								<form class="menu-create-form" onSubmit=${create}>
									<h1>New Game</h1>

									<label for="factory-name">Save name</label>
									<input
										id="factory-name"
										type="text"
										value=${name}
										maxlength="40"
										placeholder="Name your factory"
										autofocus
										required
										autocomplete="off"
										onInput=${(event) => setName(event.target.value)}
									/>

									<div class="menu-setting-row">
										<div>
											<label for="new-game-tutorials"> Enable tutorials </label>
											<p>Guided lessons for Emitters, Belts, Depots, Fusers, and Reactors.</p>
										</div>

										<input
											id="new-game-tutorials"
											type="checkbox"
											checked=${tutorialsEnabled}
											onChange=${(event) => setTutorialsEnabled(event.target.checked)}
										/>
									</div>

									<div class="menu-form-actions">
										<button type="submit" class="menu-accent" disabled=${!name.trim()}>
											Create & Play
										</button>

										<button type="button" onClick=${() => navigate("home")}>Cancel</button>
									</div>
								</form>
							</main>
						`}
						${page === "saves" &&
						html`
							<main class="menu-save-layout">
								<div class="menu-save-heading">
									<h1>Saves</h1>

									<div class="menu-save-actions">
										<label class=${`menu-import-button ${importing ? "is-busy" : ""}`}>
											${importing ? "Importing…" : "Import Backup"}
											<input
												type="file"
												accept=".nucleosynth,.json,application/json"
												disabled=${importing}
												onChange=${upload}
												aria-label="Import a Nucleosynth backup"
											/>
										</label>

										<button class="menu-accent" onClick=${() => navigate("new")}>+ New Game</button>
									</div>
								</div>

								<p class="menu-explanation">
									Saves are stored in this browser. Export backups before clearing browser data.
									Imports create separate saves.
								</p>

								${!saves.length && html` <div class="menu-empty">No saves yet.</div> `}

								<div class="menu-save-list">
									${saves.map(
										(save) => html`
											<article class="menu-save-row" key=${save.id}>
												<div class="menu-save-info">
													<h2>${save.name}</h2>
													<p>
														${formatMoney(save.money, preferences)}
														<span>·</span>
														${save.machines} machines
													</p>
													<small> ${new Date(save.updatedAt).toLocaleString()} </small>
												</div>

												<div class="menu-save-actions">
													<button
														class="menu-accent"
														disabled=${!save.compatible}
														onClick=${() => load(save.id)}
													>
														Load
													</button>

													<button disabled=${!save.compatible} onClick=${() => download(save.id)}>
														Export
													</button>

													<button
														onClick=${() => {
															setRenaming(save.id);
															setRenameText(save.name);
															setDeleting(null);
															setError("");
														}}
													>
														Rename
													</button>

													<button
														class="menu-danger"
														onClick=${() => {
															setDeleting(save.id);
															setRenaming(null);
															setError("");
														}}
													>
														Delete
													</button>
												</div>

												${renaming === save.id &&
												html`
													<form
														class="menu-save-edit"
														onSubmit=${(event) => rename(event, save.id)}
													>
														<input
															aria-label="Save name"
															value=${renameText}
															maxlength="40"
															required
															autofocus
															onInput=${(event) => setRenameText(event.target.value)}
														/>
														<button
															type="submit"
															class="menu-accent"
															disabled=${!renameText.trim()}
														>
															Save Name
														</button>
														<button type="button" onClick=${() => setRenaming(null)}>Cancel</button>
													</form>
												`}
												${deleting === save.id &&
												html`
													<div class="menu-delete-confirm">
														<p>Permanently delete “${save.name}”?</p>
														<button class="menu-danger" onClick=${() => remove(save.id)}>
															Delete Save
														</button>
														<button onClick=${() => setDeleting(null)}>Cancel</button>
													</div>
												`}
											</article>
										`,
									)}
								</div>
							</main>
						`}
						${page === "settings" &&
						html`
							<main class="menu-content-layout">
								<h1>Settings</h1>
								<p class="menu-explanation">Applied immediately and remembered in this browser.</p>

								<div class="menu-setting-row">
									<div>
										<label for="grid-opacity"> Grid visibility </label>
										<p>Adjust the gameplay and main-menu grids.</p>
									</div>
									<div class="menu-range-control">
										<input
											id="grid-opacity"
											type="range"
											min="0"
											max="100"
											step="5"
											value=${Math.round(preferences.gridOpacity * 100)}
											onInput=${(event) =>
												changeSetting({
													gridOpacity: Number(event.target.value) / 100,
												})}
										/>
										<output for="grid-opacity">
											${Math.round(preferences.gridOpacity * 100)}%
										</output>
									</div>
								</div>

								<div class="menu-setting-row">
									<div>
										<label for="particle-effects"> Particle effects </label>
										<p>
											Show the orbiting sparks in Fusers and Reactors. Transported items stay
											visible.
										</p>
									</div>
									<input
										id="particle-effects"
										type="checkbox"
										checked=${preferences.particleEffects}
										onChange=${(event) =>
											changeSetting({
												particleEffects: event.target.checked,
											})}
									/>
								</div>

								<div class="menu-setting-row">
									<div>
										<label for="number-format"> Number format </label>
										<p>Choose how money is displayed.</p>
									</div>
									<select
										id="number-format"
										value=${preferences.numberFormat}
										onChange=${(event) =>
											changeSetting({
												numberFormat: event.target.value,
											})}
									>
										<option value="abbreviated">Abbreviated — $1.25m</option>
										<option value="full">Full — $1,250,000</option>
										<option value="scientific">Scientific — $1.25e+6</option>
									</select>
								</div>

								<div class="menu-setting-row">
									<div>
										<label for="decimal-places"> Decimal places </label>
										<p>Used for abbreviated and scientific numbers.</p>
									</div>
									<select
										id="decimal-places"
										value=${preferences.decimalPlaces}
										onChange=${(event) =>
											changeSetting({
												decimalPlaces: Number(event.target.value),
											})}
									>
										${[0, 1, 2, 3].map((value) => html` <option value=${value}>${value}</option> `)}
									</select>
								</div>

								<div class="menu-number-preview">Preview: ${formatMoney(1234567, preferences)}</div>

								<button onClick=${restoreDefaults}>Restore Defaults</button>
							</main>
						`}
						${page === "help" &&
						html`
							<main class="menu-content-layout menu-help">
								<h1>How to Play</h1>
								<p class="menu-explanation">
									Build production lines that turn particles into elements, then combine elements
									into compounds and sell the output.
								</p>

								${typeof onReplayTutorial === "function" &&
								html`
									<section>
										<h2>Guided tutorials</h2>
										<p>
											Enable tutorials when creating a factory, or replay a lesson in your Continue
											factory.
										</p>

										${continueSave ?
											html`
												<p>
													Replay in:
													<strong> ${continueSave.name} </strong>
												</p>
											`
										:	html` <p>Create a factory first to use the replay buttons.</p> `}

										<div class="menu-form-actions">
											<button
												type="button"
												class="menu-accent"
												disabled=${!continueSave}
												onClick=${() => replay("basics")}
											>
												Replay basics
											</button>
											<button
												type="button"
												disabled=${!continueSave}
												onClick=${() => replay("reactor")}
											>
												Replay Reactor
											</button>
										</div>
									</section>
								`}

								<section>
									<h2>1. Start with particles</h2>
									<p>
										Place an <strong>Emitter</strong>. Select it to choose the particle it produces.
									</p>
								</section>

								<section>
									<h2>2. Connect your machines</h2>
									<p>
										Use <strong>Belts</strong> to move items in the arrow direction. Use a
										<strong> Splitter</strong> to distribute items between its outputs.
									</p>
								</section>

								<section>
									<h2>3. Make elements</h2>
									<p>
										Select a <strong>Fuser</strong> and choose an element recipe. Supply the
										required particles through its input sides. Finished elements leave through its
										output nozzle.
									</p>
								</section>

								<section>
									<h2>4. Make compounds</h2>
									<p>
										Select a <strong>Reactor</strong> and choose a compound recipe. Supply the
										required elements to produce compounds.
									</p>
								</section>

								<section>
									<h2>5. Sell your production</h2>
									<p>
										Send items into a <strong>Depot </strong>
										to earn money and expand your factory.
									</p>
								</section>

								<section>
									<h2>Keyboard shortcuts</h2>
									<dl class="menu-shortcuts">
										<dt><kbd>Q</kbd></dt>
										<dd>Select tool</dd>

										<dt><kbd>X</kbd></dt>
										<dd>Erase tool</dd>

										<dt><kbd>R</kbd></dt>
										<dd>
											Rotate placement direction while building; otherwise choose the Rotate tool.
										</dd>

										<dt><kbd>Shift + R</kbd></dt>
										<dd>Change placement direction with any tool.</dd>

										<dt><kbd>Esc</kbd></dt>
										<dd>
											In-game: save and return to the main menu. In menu subpages: go back or cancel
											an edit.
										</dd>
									</dl>
									<p>Build buttons show their own keyboard shortcuts.</p>
								</section>

								<section>
									<h2>Keep your factory safe</h2>
									<p>
										The game autosaves while playing and saves before returning to the menu. Export
										backups from the Saves page—browser storage is not a permanent backup.
									</p>
								</section>

								<p class="menu-explanation">
									I feel the need to clarify that Nucleosynth is a simplified chemistry game, not real-life where u can blow things up with uranium and plutonium. 
								</p>
							</main>
						`}
						${page === "credits" &&
						html`
							<main class="menu-credits-layout">
								<div class="menu-credits-content">
									<h1>Credits</h1>

									<div class="menu-credit-entry">
										<span class="menu-credit-role"> Created by </span>
										<h2>Elijah Hensley</h2>
										<p>All for extra credit in Chem, which I desperately need for an A</p>
										<p>Thanks Ms. Sanchez!</p>
									</div>

									<div class="menu-credits-signature">Nucleosynth</div>
								</div>
							</main>
						`}
						${notice && html` <div class="menu-feedback" role="status">${notice}</div> `}
						${error && html` <div class="menu-feedback menu-error" role="alert">${error}</div> `}
					</div>
				`}

			<footer class="menu-version">v${GAME_VERSION}</footer>
		</div>
	`;
}
