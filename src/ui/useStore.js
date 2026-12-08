import { useState, useEffect } from "../../vendor/preact-htm.js";

export function useStore(store) {
	const [state, setState] = useState(store.get());

	useEffect(() => {
		// Catch up on anything that changed before we subscribed (this was the $0 bug)
		setState(store.get());
		return store.subscribe(setState);
	}, [store]);

	return state;
}
