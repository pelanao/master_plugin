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
export class PluginSettingTab {}
export function setIcon(): void {}
export function setTooltip(): void {}
export class Scope {
	register(): unknown {
		return {};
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
export async function requestUrl(): Promise<unknown> {
	return { status: 200, headers: {}, text: '' };
}
