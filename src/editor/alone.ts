/** Only one tab of a browser does it: `run`, once nobody else does. `elsewhere`: called when somebody is. */
export async function alone(name: string, signal: AbortSignal, run: () => Promise<void>, elsewhere = () => {}) {
	if (!navigator.locks) return run();
	const mine = await navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
		if (lock) await run();
		return Boolean(lock);
	});
	if (mine || signal.aborted) return;
	elsewhere();
	await navigator.locks.request(name, { signal }, run);
}
