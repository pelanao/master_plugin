import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserPageTitle, closeBrowser } from '../src/modules/fetch-link-title/browser-title';

test('closing the browser (module off, plugin unloaded) ends titles still loading and removes the download listener', async () => {
	const listeners: unknown[] = [];
	const session = {
		on: (_event: string, listener: unknown) => listeners.push(listener),
		removeListener: (_event: string, listener: unknown) => listeners.splice(listeners.indexOf(listener), 1),
		setPermissionRequestHandler() {},
	};
	const windows: { destroyed: boolean }[] = [];
	class BrowserWindow {
		destroyed = false;
		webContents = { session, setAudioMuted() {}, setWindowOpenHandler() {}, on() {}, isLoading: () => true, getURL: () => '', getTitle: () => '' };
		constructor() {
			windows.push(this);
		}
		async loadURL() {}
		isDestroyed() {
			return this.destroyed;
		}
		destroy() {
			this.destroyed = true;
		}
	}
	(globalThis as Record<string, unknown>).window = { setInterval, clearInterval, setTimeout, clearTimeout, electron: { remote: { BrowserWindow } } };
	const title = browserPageTitle('https://slow.example/');
	assert.equal(listeners.length, 1, 'downloads refused while loading');
	closeBrowser();
	assert.equal(await title, '');
	assert.ok(windows[0]!.destroyed);
	assert.deepEqual(listeners, []);
	delete (globalThis as Record<string, unknown>).window;
});
