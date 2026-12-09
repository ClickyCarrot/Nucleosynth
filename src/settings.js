import { createStore } from "./store.js";

const KEY = "nucleosynth-settings";

export const GAME_VERSION = "1.2.0";

const DEFAULTS = {
	gridOpacity: 1,
	particleEffects: true,
	numberFormat: "abbreviated",
	decimalPlaces: 2,
};

function normalize(value = {}) {
	return {
		gridOpacity:
			Number.isFinite(value.gridOpacity) ?
				Math.max(0, Math.min(1, value.gridOpacity))
			:	DEFAULTS.gridOpacity,
		particleEffects:
			typeof value.particleEffects === "boolean" ? value.particleEffects : DEFAULTS.particleEffects,
		numberFormat:
			["abbreviated", "full", "scientific"].includes(value.numberFormat) ?
				value.numberFormat
			:	DEFAULTS.numberFormat,
		decimalPlaces:
			[0, 1, 2, 3].includes(value.decimalPlaces) ? value.decimalPlaces : DEFAULTS.decimalPlaces,
	};
}

function readSettings() {
	try {
		const raw = localStorage.getItem(KEY);
		return raw ? normalize(JSON.parse(raw)) : { ...DEFAULTS };
	} catch {
		return { ...DEFAULTS };
	}
}

export const settings = createStore(readSettings());

export function updateSettings(patch) {
	const next = normalize({ ...settings.get(), ...patch });

	// Persist first so a failed write doesn't pretend to succeed.
	localStorage.setItem(KEY, JSON.stringify(next));
	settings.set(next);
}

export function resetSettings() {
	updateSettings(DEFAULTS);
}

export function formatMoney(value, options = settings.get()) {
	const amount = Math.floor(value);
	const decimals = options.decimalPlaces;

	if (Number.isNaN(amount)) return "$—";
	if (!Number.isFinite(amount)) return amount < 0 ? "-$∞" : "$∞";

	const negative = amount < 0;
	const absolute = Math.abs(amount);
	const prefix = negative ? "-$" : "$";

	if (options.numberFormat === "full") {
		return prefix + absolute.toLocaleString("en-US");
	}

	if (options.numberFormat === "scientific" && absolute >= 1000) {
		return prefix + absolute.toExponential(decimals);
	}

	if (absolute < 1000) {
		return prefix + absolute;
	}

	const suffixes = ["", "k", "m", "b", "t", "q", "Q", "s", "S", "o", "n", "d"];

	let scaled = absolute;
	let tier = 0;

	while (scaled >= 1000 && tier < suffixes.length - 1) {
		scaled /= 1000;
		tier++;
	}

	if (Number(scaled.toFixed(decimals)) >= 1000) {
		if (tier < suffixes.length - 1) {
			scaled /= 1000;
			tier++;
		} else {
			return prefix + absolute.toExponential(decimals);
		}
	}

	return prefix + scaled.toFixed(decimals) + suffixes[tier];
}
