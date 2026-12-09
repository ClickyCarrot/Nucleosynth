import { html, useEffect, useState } from "../../vendor/preact-htm.js";
import { setTool } from "../state.js";
import { getTutorialView, setTutorialEnabled, skipTutorial, replayTutorial } from "../tutorial.js";

const TOOL_NAMES = {
	source: "Emitter",
	belt: "Belt",
	seller: "Depot",
	fuser: "Fuser",
	reactor: "Reactor",
};

export function TutorialPanel({ world }) {
	const [, refresh] = useState(0);
	const [controlsOpen, setControlsOpen] = useState(false);
	const view = getTutorialView(world);

	function change(action) {
		action();
		refresh((value) => value + 1);
	}

	useEffect(() => {
		const timer = setInterval(() => {
			refresh((value) => value + 1);
		}, 200);

		return () => clearInterval(timer);
	}, [world]);

	// Keep hooks above this return so Preact's hook order stays consistent.
	// Hide guidance when disabled or when every lesson is finished/skipped.
	if (!view.enabled || (view.basicsDone && view.reactorDone)) {
		return null;
	}

	return html`
		<aside id="tutorial-panel" aria-label="Tutorial guidance">
			<div class="tutorial-heading">
				<strong>
					${view.step ?
						view.lesson === "basics" ?
							"Factory basics"
						:	"Reactor tutorial"
					:	"Tutorials"}
				</strong>

				<button
					type="button"
					aria-expanded=${controlsOpen}
					onClick=${() => setControlsOpen(!controlsOpen)}
				>
					${controlsOpen ? "Hide controls" : "Controls"}
				</button>
			</div>

			${view.step &&
			html`
				<div class="tutorial-progress">
					Step ${view.index + 1} of ${view.total}
					<progress
						value=${view.index}
						max=${view.total}
						aria-label="Completed tutorial steps"
					></progress>
				</div>

				<h2>${view.step.title}</h2>
				<p aria-live="polite">${view.step.text}</p>

				<div class="tutorial-actions">
					${view.step.tool &&
					html`
						<button type="button" class="tutorial-accent" onClick=${() => setTool(view.step.tool)}>
							Choose ${TOOL_NAMES[view.step.tool]}
						</button>
					`}

					<button type="button" onClick=${() => change(() => skipTutorial(world))}>
						Skip lesson
					</button>
				</div>
			`}
			${!view.step &&
			html`
				<p class="tutorial-idle">
					${view.basicsDone ?
						"Factory basics complete. Place a Reactor to begin its lesson."
					:	"Guidance will resume when the factory updates."}
				</p>
			`}
			${controlsOpen &&
			html`
				<div class="tutorial-settings">
					<label>
						<input
							type="checkbox"
							checked=${view.enabled}
							onChange=${(event) => change(() => setTutorialEnabled(world, event.target.checked))}
						/>
						Enable tutorials for this save
					</label>

					<div class="tutorial-actions">
						<button type="button" onClick=${() => change(() => replayTutorial(world, "basics"))}>
							Replay basics
						</button>

						<button type="button" onClick=${() => change(() => replayTutorial(world, "reactor"))}>
							Replay Reactor
						</button>
					</div>

					<small>
						Disabling hides guidance without resetting progress. Skipping ends only the current
						lesson. When all lessons are finished, this panel disappears. Replay lessons from Main
						Menu → How to Play.
					</small>
				</div>
			`}
		</aside>
	`;
}
