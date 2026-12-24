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

/** `html` after the policy, so the policy applies to all of it. */
function withPolicy(html: string): string {
	return `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">${html}`;
}

function escapeAttribute(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** The `srcdoc` of a widget's frame. */
export function sandboxedDocument(html: string): string {
	const inner = escapeAttribute(withPolicy(NO_WEBRTC + html.replace(LINKS, '')));
	return withPolicy(
		'<style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block}</style>' +
			`<iframe sandbox="${SANDBOX}" srcdoc="${inner}"></iframe>`,
	);
}
