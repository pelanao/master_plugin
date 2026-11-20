import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { FakeInput, MarkdownPreviewRenderer, Notice, Setting } from 'obsidian';
import { parseBlock } from '../src/modules/macromolecule-viewer/block';
import { RENDERERS } from '../src/modules/macromolecule-viewer/renderer';
import { ViewerFiles } from '../src/modules/macromolecule-viewer/viewer-files';
import { StructureFileView } from '../src/modules/macromolecule-viewer/file-view';
import {
	DEFAULT_MACROMOLECULE_VIEWER_SETTINGS,
	macromoleculeViewerSettingDefinitions,
} from '../src/modules/macromolecule-viewer/settings';
import { drawDefinitions } from './support/draw-definitions';
import { fakeApp, fakePlugin } from './support/fakes';

const ID = 'macromolecule-viewer';

describe('molecule code block', () => {
	test('reads the file link and style', () => {
		assert.deepEqual(parseBlock('file: [[1crn.pdb]]\nstyle: stick\n'), {
			file: '1crn.pdb',
			style: 'stick',
		});
		assert.deepEqual(parseBlock('file: proteins/4hhb.cif'), { file: 'proteins/4hhb.cif' });
		assert.deepEqual(parseBlock('  file:  ![[a.pdb|alias]]  '), { file: 'a.pdb' }, 'embeds and aliases');
	});

	test('says what is wrong instead of ignoring it', () => {
		assert.match(parseBlock('') as string, /file:/);
		assert.match(parseBlock('file: a.pdb\nstyle: ribbon') as string, /Unknown style "ribbon"/);
		assert.match(parseBlock('file: a.pdb\ncolour: red') as string, /Can't read "colour: red"/);
		assert.match(parseBlock('[[a.pdb]]') as string, /Can't read/);
	});
});

const registered = () => Object.hasOwn(MarkdownPreviewRenderer.codeBlockPostProcessors, 'molecule');

describe('module', () => {
	function plugin(enabled: boolean) {
		const fake = fakeApp();
		const workspace = fake.app.workspace as Record<string, unknown>;
		workspace.trigger = () => {};
		return fakePlugin(
			{ enabled: true, modules: enabled ? { [ID]: { enabled: true, settings: {} } } : {} },
			fake,
		);
	}

	test('is off by default', () => {
		const p = plugin(false);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		assert.equal(p.modules.isRunning(mod), false);
		assert.equal(registered(), false);
	});

	test('adds the code block while on, and can be switched off and on again', async () => {
		const p = plugin(true);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		assert.ok(registered());
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, 1);
		await p.modules.setEnabled(mod, false);
		assert.equal(registered(), false);
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, 0);
		await p.modules.setEnabled(mod, true);
		assert.ok(registered(), 'no "already registered" error');
		await p.modules.setEnabled(mod, false);
	});
});

describe('settings', () => {
	test('the viewer dropdown lists every backend', () => {
		Setting.drawn = [];
		drawDefinitions(
			macromoleculeViewerSettingDefinitions({ ...DEFAULT_MACROMOLECULE_VIEWER_SETTINGS }, async () => {}),
		);
		const viewer = Setting.drawn.find((s) => s.name === 'Viewer');
		assert.deepEqual(Object.keys(viewer?.dropdowns[0]?.options ?? {}), Object.keys(RENDERERS));
		assert.equal(viewer?.dropdowns[0]?.value, '3dmol');
	});
});

describe('opening structure files in a tab', () => {
	/** The plugin under test; its module is switched off after each test, freeing the code block language. */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let current: any = null;
	afterEach(async () => {
		await current?.p.modules.setEnabled(current.mod, false);
	});
	/** A fake view registry like Obsidian 1.15.1's: claiming a taken extension throws. */
	function plugin(openFiles: boolean, taken: Record<string, string> = {}) {
		const views = new Set<string>();
		const extensions: Record<string, string> = { ...taken };
		const detached: string[] = [];
		const fake = fakeApp();
		const workspace = fake.app.workspace as Record<string, unknown>;
		workspace.trigger = () => {};
		workspace.detachLeavesOfType = (type: string) => detached.push(type);
		fake.app.viewRegistry = {
			registerView: (type: string) => {
				if (views.has(type)) throw new Error(`existing view type "${type}"`);
				views.add(type);
			},
			unregisterView: (type: string) => views.delete(type),
			registerExtensions: (exts: string[], type: string) => {
				for (const ext of exts) if (ext in extensions) throw new Error(`existing extension "${ext}"`);
				for (const ext of exts) extensions[ext] = type;
			},
			unregisterExtensions: (exts: string[]) => {
				for (const ext of exts) delete extensions[ext];
			},
		};
		const p = fakePlugin(
			{ enabled: true, modules: { [ID]: { enabled: true, settings: { openFiles } } } },
			fake,
		);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		current = { p, mod };
		return { p, mod, views, extensions, detached };
	}
	const VIEW = 'master-plugin-structure';

	test('is off by default', () => {
		assert.equal(DEFAULT_MACROMOLECULE_VIEWER_SETTINGS.openFiles, false);
		const { views, extensions } = plugin(false);
		assert.equal(views.size, 0);
		assert.deepEqual(extensions, {});
	});

	test('claims the structure file types while on, and closes its tabs when the module turns off', async () => {
		const { p, mod, views, extensions, detached } = plugin(true);
		assert.ok(views.has(VIEW));
		assert.deepEqual(extensions, { pdb: VIEW, ent: VIEW, cif: VIEW, mmcif: VIEW });
		await p.modules.setEnabled(mod, false);
		assert.equal(views.size, 0);
		assert.deepEqual(extensions, {});
		assert.deepEqual(detached, [VIEW]);
		await p.modules.setEnabled(mod, true);
		assert.ok(views.has(VIEW), 'no "existing view type" error');
	});

	test('the switch registers and removes the view right away', async () => {
		const { mod, views } = plugin(false);
		Setting.drawn = [];
		drawDefinitions(mod.settingDefinitions());
		const toggle = Setting.drawn.find((s) => s.name === 'Open structure files in a tab')?.toggles[0];
		await toggle?.changed?.(true);
		assert.ok(views.has(VIEW));
		await toggle?.changed?.(false);
		assert.equal(views.size, 0);
	});

	test('leaves a file type another plugin opens to it, and says so', async () => {
		Notice.shown = [];
		const { p, mod, extensions } = plugin(true, { cif: 'other-plugin' });
		assert.deepEqual(extensions, { cif: 'other-plugin', pdb: VIEW, ent: VIEW, mmcif: VIEW });
		assert.match(Notice.shown.join('\n'), /\.cif files already open in another view/);
		await p.modules.setEnabled(mod, false);
		assert.deepEqual(extensions, { cif: 'other-plugin' }, "the other plugin's is kept");
	});
});

describe('settings changes reach viewers already on screen', () => {
	/** An element that records what the code does to it. */
	interface FakeEl {
		isConnected: boolean;
		closest(): unknown;
		onNodeInserted(): () => void;
		css: Record<string, string>;
		children: FakeEl[];
		text: string;
		addClass(): void;
		setCssProps(props: Record<string, string>): void;
		empty(): void;
		createDiv(opts?: unknown): FakeEl;
		remove(): void;
	}
	/** The pane the blocks are in, with a ResizeObserver stand-in to resize it. */
	const pane = { clientHeight: 800 };
	const observers: (() => void)[] = [];
	const paneResized = () => observers.forEach((callback) => callback());
	(globalThis as Record<string, unknown>).ResizeObserver = class {
		constructor(callback: () => void) {
			observers.push(callback);
		}
		observe() {}
		disconnect() {}
	};
	function fakeEl(parent?: FakeEl): FakeEl {
		const el: FakeEl = {
			isConnected: true,
			closest: () => pane,
			onNodeInserted: () => () => {},
			css: {},
			children: [],
			text: '',
			addClass() {},
			setCssProps: (props) => Object.assign(el.css, props),
			empty: () => {
				el.children = [];
			},
			createDiv: (opts) => {
				const child = fakeEl(el);
				child.text = (opts as { text?: string } | undefined)?.text ?? '';
				el.children.push(child);
				return child;
			},
			remove: () => {
				if (parent) parent.children = parent.children.filter((c) => c !== el);
			},
		};
		return el;
	}

	/** Viewer files that record calls instead of drawing. */
	interface Drawn {
		backend: string;
		styles: string[];
		resizes: number;
		disposed: boolean;
	}
	const drawn: Drawn[] = [];
	const fakeViewer = (backend: string) => ({
		createRenderer: (container: FakeEl) => {
			const d: Drawn = { backend, styles: [], resizes: 0, disposed: false };
			drawn.push(d);
			return {
				load: async () => {},
				setStyle: (style: string) => d.styles.push(style),
				resize: () => d.resizes++,
				dispose: () => {
					d.disposed = true;
					container.remove();
				},
			};
		},
	});
	const renderers = RENDERERS as unknown as Record<string, unknown>;
	afterEach(() => {
		delete renderers.other;
	});

	async function setUp(saved: Record<string, unknown> = {}) {
		drawn.length = 0;
		renderers.other = { name: 'Other', file: 'viewer-other.js' };
		pane.clientHeight = 800;
		observers.length = 0;
		const fake = fakeApp();
		(fake.app.workspace as Record<string, unknown>).trigger = () => {};
		fake.app.metadataCache = { getFirstLinkpathDest: (name: string) => ({ name, extension: 'pdb' }) };
		fake.app.vault = { cachedRead: async () => 'ATOM' };
		const p = fakePlugin({ enabled: true, modules: { [ID]: { enabled: true, settings: saved } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		mod.viewerFiles = {
			load: async (file: string) => fakeViewer(file === 'viewer-3dmol.js' ? '3dmol' : 'other'),
		};
		const handler = MarkdownPreviewRenderer.codeBlockPostProcessors.molecule;
		const block = async (source: string) => {
			const el = fakeEl();
			handler?.(source, el, { sourcePath: 'note.md', addChild: (c: { load(): void }) => c.load() });
			await new Promise((resolve) => setTimeout(resolve, 0));
			return el;
		};
		const plain = await block('file: a.pdb');
		const sticks = await block('file: b.pdb\nstyle: stick');
		Setting.drawn = [];
		drawDefinitions(mod.settingDefinitions());
		const row = (name: string) => Setting.drawn.find((s) => s.name === name);
		const off = () => p.modules.setEnabled(mod, false);
		return { mod, plain, sticks, row, off };
	}
	const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

	test('the height changes in place, without drawing again', async () => {
		const { plain, sticks, row, off } = await setUp();
		const input = row('Viewer height')?.texts[0]?.inputEl as unknown as { force(value: string): void };
		input.force('650'); // within Range: 50-1000
		await settle();
		for (const el of [plain, sticks]) assert.equal(el.css['--master-plugin-molecule-height'], '650px');
		assert.equal(drawn.length, 2, 'no new viewers');
		assert.deepEqual(drawn.map((d) => d.resizes), [1, 1]);
		await off();
	});

	const heightOf = (el: FakeEl) => el.css['--master-plugin-molecule-height'];
	type Row = Setting | undefined;
	const box = (row: Row) => row?.texts.at(-1)?.inputEl as unknown as FakeInput;

	test('switching the height to % uses the pane height, and switching back restores the px value', async () => {
		const { mod, plain, row, off } = await setUp();
		const height = row('Viewer height');
		assert.deepEqual(height?.descLines, ['Range: 50-1000']);
		await height?.dropdowns[0]?.changed?.('%');
		assert.equal(mod.settings.heightUnit, '%');
		assert.deepEqual(height?.descLines, ['Range: 10-100'], 'the range line follows the unit');
		assert.equal(box(height).value, '50');
		assert.ok((height?.texts[0]?.inputEl as unknown as FakeInput).removed, 'the px box is gone');
		await settle();
		assert.equal(heightOf(plain), '400px', '50% of an 800 px pane');

		box(height).force('25');
		await settle();
		assert.equal(heightOf(plain), '200px');
		pane.clientHeight = 1200;
		paneResized();
		assert.equal(heightOf(plain), '300px', 'follows the pane');

		await height?.dropdowns[0]?.changed?.('px');
		assert.deepEqual(height?.descLines, ['Range: 50-1000']);
		assert.equal(box(height).value, '400', 'the px value was kept');
		await settle();
		assert.equal(heightOf(plain), '400px');
		assert.equal(mod.settings.heightPercent, 25, 'the % value was kept');
		pane.clientHeight = 500;
		paneResized();
		assert.equal(heightOf(plain), '400px', 'px ignores the pane');
		await off();
	});

	test('a saved % height draws at that share of the pane', async () => {
		const { plain, row, off } = await setUp({ heightUnit: '%', heightPercent: 75 });
		assert.equal(heightOf(plain), '600px');
		assert.equal(box(row('Viewer height')).value, '75');
		await off();
	});

	test('the default style reaches only blocks without their own style', async () => {
		const { row, off } = await setUp();
		await row('Default style')?.dropdowns[0]?.changed?.('sphere');
		assert.deepEqual(drawn.map((d) => d.styles), [['cartoon', 'sphere'], ['stick']]);
		await off();
	});

	test('a new viewer library redraws every block with it', async () => {
		const { plain, row, off } = await setUp();
		await row('Viewer')?.dropdowns[0]?.changed?.('other');
		await settle();
		assert.deepEqual(drawn.map((d) => [d.backend, d.disposed]), [
			['3dmol', true],
			['3dmol', true],
			['other', false],
			['other', false],
		]);
		assert.deepEqual(drawn.slice(2).map((d) => d.styles), [['cartoon'], ['stick']]);
		assert.equal(plain.children.length, 1, 'the old viewer is gone');
		await off();
		assert.ok(drawn.every((d) => d.disposed), 'turning the module off frees every viewer');
	});
});

describe('viewer files', () => {
	const code = new TextEncoder().encode('export function createRenderer() {}').buffer;
	const hashOf = async (bytes: ArrayBuffer) =>
		Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
			b.toString(16).padStart(2, '0'),
		).join('');

	function files(stored: Record<string, ArrayBuffer>, hashes: Record<string, string>) {
		const reads: string[] = [];
		const ran: ArrayBuffer[] = [];
		const viewerFiles = new ViewerFiles(
			async (path) => {
				reads.push(path);
				const bytes = stored[path];
				if (!bytes) throw new Error('ENOENT');
				return bytes;
			},
			'.obsidian/plugins/master_plugin',
			hashes,
			async (bytes) => {
				ran.push(bytes);
				return { createRenderer: () => null };
			},
		);
		return { viewerFiles, reads, ran };
	}
	const PATH = '.obsidian/plugins/master_plugin/viewer-3dmol.js';

	test('runs a file whose fingerprint matches, and reads it only once', async () => {
		const { viewerFiles, reads, ran } = files({ [PATH]: code }, { 'viewer-3dmol.js': await hashOf(code) });
		await viewerFiles.load('viewer-3dmol.js');
		await viewerFiles.load('viewer-3dmol.js');
		assert.deepEqual(reads, [PATH]);
		assert.deepEqual(ran, [code], 'the bytes checked are the bytes run');
	});

	test('refuses a changed file and names it', async () => {
		const tampered = new TextEncoder().encode('export function createRenderer() { steal(); }').buffer;
		const { viewerFiles, ran } = files({ [PATH]: tampered }, { 'viewer-3dmol.js': await hashOf(code) });
		await assert.rejects(viewerFiles.load('viewer-3dmol.js'), /viewer-3dmol\.js in the plugin folder isn't the one main\.js was built with/);
		assert.equal(ran.length, 0);
	});

	test('says which file is missing, and tries again once it is there', async () => {
		const stored: Record<string, ArrayBuffer> = {};
		const { viewerFiles, ran } = files(stored, { 'viewer-3dmol.js': await hashOf(code) });
		await assert.rejects(viewerFiles.load('viewer-3dmol.js'), /viewer-3dmol\.js is missing from the plugin folder/);
		stored[PATH] = code;
		await viewerFiles.load('viewer-3dmol.js');
		assert.equal(ran.length, 1);
	});

	test('refuses a file main.js has no fingerprint for', async () => {
		const { viewerFiles, ran } = files({ [PATH]: code }, {});
		await assert.rejects(viewerFiles.load('viewer-3dmol.js'), /isn't the one main\.js was built with/);
		assert.equal(ran.length, 0);
	});
});

describe('structure tab', () => {
	test("doesn't override View.close, which closing a tab calls", () => {
		assert.equal(Object.hasOwn(StructureFileView.prototype, 'close'), false);
	});

	test('the plugin unloads cleanly with a structure tab open', async () => {
		let create: ((leaf: unknown) => StructureFileView) | null = null;
		const leaves: { detach(): void }[] = [];
		const fake = fakeApp();
		const workspace = fake.app.workspace as Record<string, unknown>;
		workspace.trigger = () => {};
		workspace.detachLeavesOfType = () => {
			for (const leaf of leaves.splice(0)) leaf.detach();
		};
		fake.app.viewRegistry = {
			registerView: (_type: string, factory: typeof create) => (create = factory),
			unregisterView: () => {},
			registerExtensions: () => {},
			unregisterExtensions: () => {},
		};
		const p = fakePlugin(
			{ enabled: true, modules: { [ID]: { enabled: true, settings: { openFiles: true } } } },
			fake,
		);
		p.addSettingTab({});
		// A leaf like Obsidian's: detaching it closes its view.
		let closes = 0;
		const leaf = {
			detach: () => {
				closes++;
				if (closes > 5) throw new Error('detach and close call each other');
				void view.close();
			},
		};
		const view = (create as unknown as (leaf: unknown) => StructureFileView)(leaf);
		view.load();
		await view.onOpen();
		leaves.push(leaf);

		const errors: unknown[] = [];
		const consoleError = console.error;
		console.error = (...args: unknown[]) => errors.push(args);
		try {
			p.unload();
			await new Promise((resolve) => setTimeout(resolve, 0));
		} finally {
			console.error = consoleError;
		}
		assert.deepEqual(errors, []);
		assert.equal(closes, 1, 'the tab closed once');
		assert.equal(p.tabs.length, 0);
		assert.equal(registered(), false);
	});
});

describe('older saved settings', () => {
	test('load with the height in px, unchanged', () => {
		const fake = fakeApp();
		(fake.app.workspace as Record<string, unknown>).trigger = () => {};
		const p = fakePlugin({ enabled: true, modules: { [ID]: { enabled: false, settings: { height: 1500, style: 'stick' } } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		assert.deepEqual(
			[mod.settings.heightUnit, mod.settings.height, mod.settings.heightPercent, mod.settings.style],
			['px', 1500, 50, 'stick'],
			'a height past the new limit is kept until the box is edited',
		);
	});
});
