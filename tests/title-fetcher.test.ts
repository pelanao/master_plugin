import './support/dom';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fetchPageTitle } from '../src/modules/fetch-link-title/title-fetcher';
import { isChallengeTitle } from '../src/modules/fetch-link-title/url';
import { fakeWeb } from './support/obsidian-stub';

/*
 * Title fetching: a quick HTML fetch first, and a hidden browser window
 * (faked here) only for bot-check pages or pages with no title.
 *
 * The fetcher remembers sites that sent a bot-check page for as long as
 * the plugin is loaded, so each test uses its own host names.
 */

test('isChallengeTitle spots bot-check pages but not real titles', () => {
	for (const title of [
		'Checking your browser - reCAPTCHA',
		'Just a moment...',
		'Attention Required! | Cloudflare',
		'Verify you are human',
		'DDoS-Guard',
	]) {
		assert.ok(isChallengeTitle(title), title);
	}
	for (const title of [
		'Zeaxanthin | C40H56O2 | CID 5280899 - PubChem',
		'Just about everything you need',
		'Checking account basics',
	]) {
		assert.ok(!isChallengeTitle(title), title);
	}
});

const CHECK_PAGE = {
	status: 200,
	type: 'text/html; charset=utf-8',
	html: '<html><head><title>Checking your browser - reCAPTCHA</title></head></html>',
};

interface FakeWindow {
	opts: { show: boolean; webPreferences: Record<string, unknown> };
	destroyed: boolean;
}

/**
 * Fake Electron windows: each shows the bot-check title for a few polls,
 * then `realTitles[url]` (or nothing, if there's none).
 */
function installFakeBrowser(realTitles: Record<string, string>): FakeWindow[] {
	const windows: FakeWindow[] = [];
	class BrowserWindow {
		destroyed = false;
		polls = 0;
		url = '';
		webContents: Record<string, unknown>;
		constructor(public opts: FakeWindow['opts']) {
			windows.push(this);
			this.webContents = {
				session: { on() {}, setPermissionRequestHandler() {} },
				setAudioMuted() {},
				setWindowOpenHandler() {},
				on() {},
				isLoading: () => false,
				getURL: () => this.url,
				getTitle: () =>
					++this.polls < 3
						? 'Checking your browser - reCAPTCHA'
						: (realTitles[this.url] ?? this.url),
			};
		}
		async loadURL(url: string) {
			this.url = url;
		}
		isDestroyed() {
			return this.destroyed;
		}
		destroy() {
			this.destroyed = true;
		}
	}
	(globalThis as Record<string, unknown>).window = {
		setInterval,
		clearInterval,
		setTimeout,
		clearTimeout,
		electron: { remote: { BrowserWindow } },
	};
	return windows;
}

describe('fetchPageTitle', () => {
	beforeEach(() => {
		fakeWeb.pages = {};
		fakeWeb.requests = [];
	});
	afterEach(() => {
		delete (globalThis as Record<string, unknown>).window;
	});

	test('a normal page: quick fetch only, no window', async () => {
		const url = 'https://normal.example/';
		fakeWeb.pages[url] = { status: 200, type: 'text/html', html: '<title>Example Domain</title>' };
		const windows = installFakeBrowser({});
		assert.equal(await fetchPageTitle(url, { useBrowser: true }), 'Example Domain');
		assert.equal(windows.length, 0);
	});

	test('a file gets its file name, without a window', async () => {
		const url = 'https://files.example/papers/My%20Paper.pdf';
		fakeWeb.pages[url] = { status: 200, type: 'application/pdf', html: '' };
		const windows = installFakeBrowser({});
		assert.equal(await fetchPageTitle(url, { useBrowser: true }), 'My Paper.pdf');
		assert.deepEqual(fakeWeb.requests, [`HEAD ${url}`], 'headers only, file not downloaded');
		assert.equal(windows.length, 0);
	});

	test('a bot-check page with the window off: no title rather than a misleading one', async () => {
		const url = 'https://off.protected.example/page';
		fakeWeb.pages[url] = CHECK_PAGE;
		installFakeBrowser({});
		assert.equal(await fetchPageTitle(url, { useBrowser: false }), '');
	});

	test('a bot-check page: quick fetch, then a locked-down hidden window gets the real title', async () => {
		const url = 'https://pubchem.protected.example/compound/5280899';
		fakeWeb.pages[url] = CHECK_PAGE;
		const windows = installFakeBrowser({ [url]: 'Zeaxanthin - PubChem' });

		assert.equal(await fetchPageTitle(url, { useBrowser: true }), 'Zeaxanthin - PubChem');
		assert.deepEqual(fakeWeb.requests, [`HEAD ${url}`, `GET ${url}`], 'quick fetch tried first');
		assert.equal(windows.length, 1);
		const [win] = windows;
		assert.ok(win?.destroyed, 'window closed afterwards');
		assert.equal(win?.opts.show, false, 'hidden');
		const prefs = win?.opts.webPreferences ?? {};
		assert.equal(prefs.nodeIntegration, false);
		assert.equal(prefs.contextIsolation, true);
		assert.equal(prefs.sandbox, true);
		assert.equal(prefs.webSecurity, true);
		assert.ok(!String(prefs.partition).startsWith('persist:'), 'private in-memory session');
	});

	test('a site that sent a bot-check page goes straight to the window next time', async () => {
		const first = 'https://remembered.protected.example/a';
		const second = 'https://remembered.protected.example/b';
		fakeWeb.pages[first] = CHECK_PAGE;
		fakeWeb.pages[second] = CHECK_PAGE;
		const windows = installFakeBrowser({ [first]: 'Page A', [second]: 'Page B' });

		assert.equal(await fetchPageTitle(first, { useBrowser: true }), 'Page A');
		fakeWeb.requests = [];
		assert.equal(await fetchPageTitle(second, { useBrowser: true }), 'Page B');
		assert.deepEqual(fakeWeb.requests, [], 'quick fetch skipped');
		assert.equal(windows.length, 2);
		assert.ok(windows.every((w) => w.destroyed));
	});

	test('an unreachable page gets no title and no window', async () => {
		const url = 'https://gone.example/missing';
		fakeWeb.pages[url] = { status: 404, type: 'text/html', html: '<title>Not Found</title>' };
		const windows = installFakeBrowser({});
		assert.equal(await fetchPageTitle(url, { useBrowser: true }), '');
		assert.equal(windows.length, 0);
	});
});
