/*
 * Stand-in for the 'obsidian' package, which only exists inside the app.
 * Only covers what the plugin's code touches when loading and switching
 * modules; it renders no UI. Component mirrors Obsidian 1.15.1's: load()
 * runs onload once, unload() runs every registered cleanup then onunload.
 */

export class Component {
	_loaded = false;
	_events: (() => void)[] = [];
	/** Test helpers: how often load()/unload() actually ran. */
	loads = 0;
	unloads = 0;

	load(): void {
		if (this._loaded) return;
		this._loaded = true;
		this.loads++;
		this.onload();
	}

	unload(): void {
		if (!this._loaded) return;
		this._loaded = false;
		this.unloads++;
		while (this._events.length > 0) this._events.pop()?.();
		this.onunload();
	}

	onload(): void {}
	onunload(): void {}
	register(cb: () => void): void {
		this._events.push(cb);
	}
	registerEvent(): void {}
}

export class Notice {
	static shown: string[] = [];
	constructor(message: string) {
		Notice.shown.push(message);
	}
}

export class Setting {}
export class MarkdownView {}
export class PluginSettingTab {}
export function setIcon(): void {}
export function setTooltip(): void {}
type KeyHandler = (evt: KeyboardEvent, ctx: unknown) => unknown;

/** Keeps its handlers, so tests can simulate key presses. */
export class Scope {
	handlers: { modifiers: string[] | null; key: string | null; func: KeyHandler }[] = [];
	register(modifiers: string[] | null, key: string | null, func: KeyHandler): unknown {
		const handler = { modifiers, key, func };
		this.handlers.push(handler);
		return handler;
	}
	unregister(): void {}
}
/** Tests run as if on desktop macOS. */
export const Platform = {
	isDesktop: true,
	isDesktopApp: true,
	isMobile: false,
	isMobileApp: false,
	isMacOS: true,
	isWin: false,
	isLinux: false,
};
/**
 * Pages `requestUrl` serves, by address, and the requests it got
 * ("GET https://…", "HEAD https://…"). Addresses without a page get an
 * empty 200 answer.
 */
export const fakeWeb = {
	pages: {} as Record<string, { status: number; type: string; html: string }>,
	requests: [] as string[],
};

export async function requestUrl(req?: { url: string; method?: string }): Promise<unknown> {
	if (!req) return { status: 200, headers: {}, text: '' };
	fakeWeb.requests.push(`${req.method ?? 'GET'} ${req.url}`);
	const page = fakeWeb.pages[req.url];
	if (!page) return { status: 200, headers: {}, text: '' };
	return {
		status: page.status,
		headers: { 'Content-Type': page.type },
		text: req.method === 'HEAD' ? '' : page.html,
	};
}
