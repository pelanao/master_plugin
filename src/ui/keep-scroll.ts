/**
 * Run `redraw` without the page jumping. Emptying a settings page to
 * redraw it briefly leaves nothing to scroll, so the browser resets the
 * scroll position; this puts it back afterwards.
 */
export function keepScroll(scrollEl: HTMLElement, redraw: () => void): void {
	const top = scrollEl.scrollTop;
	redraw();
	scrollEl.scrollTop = top;
}
