import { Platform } from 'obsidian';
import { isChallengeTitle } from './url';

/*
 * Read a page's title by loading it in a hidden Electron browser window,
 * the way the obsidian-auto-link-title plugin's default scraper did. The
 * page's own JavaScript runs, so titles set by scripts are found, and a
 * "checking your browser" page can finish its check and move on to the
 * real page, just as it would in a normal browser. Nothing here solves
 * CAPTCHAs or disguises the window: if a site insists on a visible
 * challenge, this gives up and returns ''.
 *
 * Desktop only. Unlike the original, the window is locked down:
 * - page code gets no Node access, and Chromium's sandbox and web
 *   security stay on;
 * - it uses a private in-memory session, so it doesn't see or keep
 *   Obsidian's cookies or storage;
 * - downloads, pop-ups and permission requests are refused, images and
 *   sound are off;
 * - it's destroyed as soon as there's an answer, or after a time limit.
 *
 * Electron's `remote` isn't in Obsidian's typings; Obsidian puts it on
 * `window.electron` (checked against Obsidian 1.15.1). Only the parts
 * used here are described.
 */
type DownloadListener = (event: { preventDefault(): void }) => void;

interface Session {
	on(event: 'will-download', listener: DownloadListener): void;
	removeListener(event: 'will-download', listener: DownloadListener): void;
	setPermissionRequestHandler(
		handler: ((contents: unknown, permission: string, callback: (granted: boolean) => void) => void) | null,
	): void;
}

interface WebContents {
	session: Session;
	getTitle(): string;
	getURL(): string;
	isLoading(): boolean;
	setAudioMuted(muted: boolean): void;
	setWindowOpenHandler(handler: () => { action: 'deny' }): void;
	on(
		event: 'did-fail-load',
		listener: (event: unknown, code: number, description: string, url: string, isMainFrame: boolean) => void,
	): void;
}

interface BrowserWindow {
	webContents: WebContents;
	loadURL(url: string): Promise<void>;
	isDestroyed(): boolean;
	destroy(): void;
}

interface Remote {
	BrowserWindow: new (options: object) => BrowserWindow;
}

/** In-memory session (no "persist:" prefix), separate from Obsidian's. */
const PARTITION = 'master-plugin-fetch-link-title';
/** How long to wait for a real title before giving up. */
const TIMEOUT_MS = 15_000;
/** How often to look at the page's title. */
const POLL_MS = 250;
/** How long a finished page with no title is given to set one with scripts. */
const NO_TITLE_GRACE_MS = 2_000;
/** Chromium's code for a load cancelled by a redirect; not a failure. */
const ERR_ABORTED = -3;

/** Sessions already locked down (the session is shared between windows), and the listener each got. */
const lockedSessions = new Map<Session, DownloadListener>();
/** How to end each title still loading: its window is destroyed and it answers ''. */
const loading = new Set<() => void>();

/**
 * Close the hidden windows still loading and undo the lockdown, for when
 * the module turns off: the session outlives the plugin, so its listener
 * would otherwise pile up with each reload.
 */
export function closeBrowser(): void {
	for (const end of loading) end();
	for (const [session, listener] of lockedSessions) {
		session.removeListener('will-download', listener);
		session.setPermissionRequestHandler(null);
	}
	lockedSessions.clear();
}

/** Whether a hidden browser window can be used here (desktop app only). */
export function canUseBrowser(): boolean {
	return getRemote() !== null;
}

/**
 * Load `url` in a hidden window and return its final title, or '' if
 * there's none, the page fails, or it doesn't settle within the limit.
 */
export function browserPageTitle(url: string): Promise<string> {
	const remote = getRemote();
	if (!remote) return Promise.resolve('');

	let win: BrowserWindow;
	try {
		win = new remote.BrowserWindow({
			show: false,
			width: 1000,
			height: 800,
			webPreferences: {
				partition: PARTITION,
				nodeIntegration: false,
				contextIsolation: true,
				sandbox: true,
				webSecurity: true,
				images: false,
				backgroundThrottling: false,
			},
		});
	} catch (error) {
		console.error('Fetch link title: could not open a hidden window', error);
		return Promise.resolve('');
	}

	const contents = win.webContents;
	lockDown(contents);

	return new Promise((resolve) => {
		let finished = false;
		let idleSince: number | null = null;

		const end = () => finish('');
		const finish = (title: string) => {
			if (finished) return;
			finished = true;
			loading.delete(end);
			window.clearInterval(poll);
			window.clearTimeout(timer);
			if (!win.isDestroyed()) win.destroy();
			resolve(title);
		};

		const check = () => {
			if (win.isDestroyed()) return finish('');
			if (contents.isLoading()) {
				idleSince = null;
				return;
			}
			const title = contents.getTitle().trim();
			// Chromium uses the address as the title when a page has none.
			const hasTitle = title.length > 0 && title !== contents.getURL();
			if (hasTitle && !isChallengeTitle(title)) return finish(title);
			if (!hasTitle) {
				idleSince ??= Date.now();
				if (Date.now() - idleSince > NO_TITLE_GRACE_MS) finish('');
			}
			// A bot-check page: keep waiting for it to move on.
		};

		loading.add(end);
		const poll = window.setInterval(check, POLL_MS);
		const timer = window.setTimeout(() => finish(''), TIMEOUT_MS);

		contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
			if (isMainFrame && code !== ERR_ABORTED) finish('');
		});
		// Redirects reject this promise with ERR_ABORTED; the poll handles the outcome.
		win.loadURL(url).catch(() => undefined);
	});
}

function lockDown(contents: WebContents): void {
	contents.setAudioMuted(true);
	contents.setWindowOpenHandler(() => ({ action: 'deny' }));
	const session = contents.session;
	if (lockedSessions.has(session)) return;
	const refuseDownload: DownloadListener = (event) => event.preventDefault();
	lockedSessions.set(session, refuseDownload);
	session.on('will-download', refuseDownload);
	session.setPermissionRequestHandler((_contents, _permission, callback) =>
		callback(false),
	);
}

function getRemote(): Remote | null {
	if (!Platform.isDesktopApp) return null;
	const remote = (window as Window & { electron?: { remote?: Partial<Remote> } })
		.electron?.remote;
	return remote?.BrowserWindow ? (remote as Remote) : null;
}
