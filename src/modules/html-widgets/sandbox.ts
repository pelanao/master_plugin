import type { Component } from 'obsidian';

/*
 * Runs a widget's HTML cut off from Obsidian, the vault and the network:
 *
 * - The frame's `sandbox` gives it an origin of its own, so its scripts can't
 *   reach the app, and no popups, downloads or navigation of the app.
 * - The policy below blocks everything loaded from outside. It also blocks
 *   workers: Obsidian turns on Node, so file access, in workers.
 * - A frame may still navigate itself (`location = 'https://…'`), which only
 *   its parent's policy can block, so the widget is in a frame within the frame.
 * - No policy covers WebRTC and `<link rel="preconnect">`, so both are taken
 *   out. HTML written to get around that could still contact a server (never
 *   the vault): with a script adding such a link, or WebRTC in a frame of its own.
 */

/** No `allow-same-origin`: with it, a widget could reach the app. */
export const SANDBOX = 'allow-scripts allow-forms';

const POLICY = [
	"default-src 'none'",
	"script-src 'unsafe-inline' 'unsafe-eval'",
	"style-src 'unsafe-inline'",
	'img-src data: blob:',
	'media-src data: blob:',
	'font-src data:',
	"worker-src 'none'",
	"frame-src 'none'",
	"connect-src 'none'",
	"form-action 'none'",
	"base-uri 'none'",
].join('; ');

const NO_WEBRTC = '<script>delete window.RTCPeerConnection;delete window.webkitRTCPeerConnection</script>';
/** Whatever a `<link>` loads is blocked anyway. */
const LINKS = /<link\b[^>]*>/gi;

/**
 * Makes the whole page fit its frame, which doesn't scroll. A page too big
 * for it is tried as it is, without its width limits, and also in two
 * columns, each shrunk until it fits; the one showing its text and widest
 * graphic largest is kept. When only its content changes size, it's shrunk
 * again but not rearranged. A side the page
 * hides its overflow on, as games filling their window do, already fits.
 */
const FIT = `<style>
	[data-fit-wide] { max-width: none !important; width: -webkit-fill-available !important; }
	[data-fit-columns] { columns: 2 !important; column-gap: 1.5rem !important; }
	[data-fit-columns] > * { break-inside: avoid; max-width: 100%; }
</style>
<script>addEventListener('load', () => {
	const root = document.documentElement;
	const hides = (side) => [root, document.body].some((el) => getComputedStyle(el)[side] === 'hidden');
	const fits = (zoom) => {
		root.style.zoom = zoom;
		return (hides('overflowX') || root.scrollWidth <= root.clientWidth + 1) && (hides('overflowY') || root.scrollHeight <= root.clientHeight + 1);
	};
	const shrink = () => {
		if (!innerHeight || fits(1)) return 1;
		let small = 0.05;
		for (let large = 1; large - small > 0.005; ) {
			const zoom = (small + large) / 2;
			if (fits(zoom)) small = zoom;
			else large = zoom;
		}
		root.style.zoom = small;
		return small;
	};

	/** The page's body and, while each holds just one element, the elements in it. */
	const wrappers = () => {
		const found = [document.body];
		for (;;) {
			const shown = [...found.at(-1).children].filter((el) => el.getClientRects().length);
			if (shown.length !== 1) return found;
			found.push(shown[0]);
		}
	};
	const apply = (layout) => {
		for (const el of document.querySelectorAll('[data-fit-wide]')) {
			el.removeAttribute('data-fit-wide');
			el.removeAttribute('data-fit-columns');
		}
		if (layout === 'as is') return true;
		const found = wrappers();
		for (const el of found) el.setAttribute('data-fit-wide', '');
		if (layout === 'wide') return true;
		const inner = found.at(-1);
		inner.setAttribute('data-fit-columns', '');
		return getComputedStyle(inner).display === 'block' && inner.children.length > 1;
	};
	const overlaps = () => [...document.querySelectorAll('[data-fit-columns] > *')].some((el) => el.scrollWidth > el.clientWidth + 2);
	/** Share of the frame's width the widest graphic takes; 1 if there is none. */
	const graphicWidth = () => {
		const widths = [...document.querySelectorAll('canvas, svg, img, video')].map((el) => el.getBoundingClientRect().width);
		return Math.max(...widths, 0) / root.getBoundingClientRect().width || 1;
	};
	let current = 'as is';
	const arrange = () => {
		if (!innerHeight) return;
		let best = 'as is';
		let bestSize = 0;
		for (const layout of ['as is', 'wide', 'columns']) {
			if (!apply(layout)) continue;
			const zoom = shrink();
			if (layout === 'as is' && zoom === 1) break;
			const size = zoom * graphicWidth();
			// Rearranged only for a visible gain.
			if (size > bestSize * 1.1 && !(layout === 'columns' && overlaps())) [best, bestSize] = [layout, size];
		}
		apply(best);
		shrink();
		// Pages that size their drawings themselves do it on resize.
		if (best !== current) dispatchEvent(new Event('resize'));
		current = best;
	};
	addEventListener('resize', (evt) => evt.isTrusted && arrange());
	arrange();
	new ResizeObserver(shrink).observe(document.body);
})</script>`;

/**
 * Key presses in a widget never reach Obsidian, so Cmd or Ctrl hands the
 * keyboard back (see addFrame) and the key that follows is pressed in
 * Obsidian itself: a widget can't fake a hotkey. Not while typing in a text
 * box, where copy, paste and undo are the widget's. Sent with the selected
 * text, to copy.
 */
const KEYS = `<script>addEventListener('keydown', (evt) => {
	if (evt.key !== 'Meta' && evt.key !== 'Control') return;
	const el = document.activeElement;
	const typing = el?.isContentEditable || el?.matches('textarea, input:not([type=range], [type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=color], [type=file])');
	if (typing) return;
	top.postMessage({ releasedWith: String(getSelection()) }, '*');
	addEventListener('focus', () => el?.focus(), { once: true }); // Back where it was, such as on a slider.
}, true)</script>`;

/** Starts the widget once its frame has a size, which games read as they start. */
const START = `<script>
	const frame = document.querySelector('iframe');
	const start = () => {
		if (frame.clientWidth) frame.srcdoc = frame.dataset.html;
		else requestAnimationFrame(start);
	};
	requestAnimationFrame(start);
</script>`;

/** `html` after the policy, so the policy applies to all of it. */
function withPolicy(html: string): string {
	return `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">${html}`;
}

function escapeAttribute(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** The `srcdoc` of a widget's frame. */
export function sandboxedDocument(html: string): string {
	const inner = escapeAttribute(withPolicy(NO_WEBRTC + KEYS + FIT + html.replace(LINKS, '')));
	return withPolicy(
		'<style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block}</style>' +
			`<iframe scrolling="no" sandbox="${SANDBOX}" data-html="${inner}"></iframe>${START}`,
	);
}

/** A frame for a widget, which runs what `srcdoc` is set to, until `owner` unloads. */
export function addFrame(el: HTMLElement, owner: Component): HTMLElement {
	const frameEl = el.createEl('iframe', { cls: 'master-plugin-html-widget', attr: { sandbox: SANDBOX } });
	const { doc, win } = el;
	/** The widget's selected text while Cmd or Ctrl has taken the keyboard from it (see KEYS). */
	let selection: string | null = null;
	owner.registerDomEvent(win, 'message', (evt: MessageEvent<{ releasedWith?: unknown } | null>) => {
		const text = evt.data?.releasedWith;
		if (typeof text !== 'string' || doc.activeElement !== frameEl || evt.source !== frameEl.contentWindow?.[0]) return;
		selection = text;
		// Clicking in a frame doesn't make its tab the active one, which hotkeys act on; focusing the frame from here does.
		frameEl.blur();
		frameEl.focus();
		frameEl.blur();
		win.focus();
	});
	owner.registerDomEvent(win, 'keyup', (evt) => {
		if (selection === null || (evt.key !== 'Meta' && evt.key !== 'Control')) return;
		selection = null;
		// Unless the hotkey moved it elsewhere.
		if (doc.activeElement === doc.body) frameEl.contentWindow?.[0]?.focus();
	});
	owner.registerDomEvent(doc, 'copy', (evt) => {
		if (!selection || doc.activeElement !== doc.body) return;
		evt.clipboardData?.setData('text/plain', selection);
		evt.preventDefault();
	});
	owner.register(() => frameEl.remove()); // Stops its scripts.
	return frameEl;
}
