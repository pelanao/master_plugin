/*
 * Stand-ins for the browser's MutationObserver and animation frames,
 * which Node doesn't have. `FakeObserver.fire()` runs every live
 * observer's callback; `window`'s frames run at once. Import for the side effect.
 */

export class FakeObserver {
	static live = new Set<FakeObserver>();
	constructor(private readonly callback: () => void) {}
	observe(): void {
		FakeObserver.live.add(this);
	}
	disconnect(): void {
		FakeObserver.live.delete(this);
	}
	static fire(): void {
		for (const observer of FakeObserver.live) observer.callback();
	}
}

const frames = {
	requestAnimationFrame: (run: () => void) => (run(), 0),
	cancelAnimationFrame: () => {},
};
Object.assign(globalThis, { MutationObserver: FakeObserver, window: { ...frames } });
