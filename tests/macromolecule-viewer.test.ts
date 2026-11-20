import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { FakeElement, FakeInput, MarkdownPreviewRenderer, Notice, Setting } from 'obsidian';
import { parseBlock } from '../src/modules/macromolecule-viewer/block';
import { RENDERERS } from '../src/modules/macromolecule-viewer/renderer';
import { ViewerFiles } from '../src/modules/macromolecule-viewer/viewer-files';
import { StructureFileView } from '../src/modules/macromolecule-viewer/file-view';
import { StructureDrawing } from '../src/modules/macromolecule-viewer/drawing';
import { DEFAULT_MACROMOLECULE_VIEWER_SETTINGS as DEFAULTS } from '../src/modules/macromolecule-viewer/settings';
import { BacklinksSection, findBacklinks, snippet } from '../src/modules/macromolecule-viewer/backlinks';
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

	test('a width line takes px or % within the Viewer width ranges', () => {
		assert.deepEqual(parseBlock('file: a.pdb\nwidth: 50%'), { file: 'a.pdb', width: '50%' });
		assert.deepEqual(parseBlock('file: a.pdb\nwidth: 300 px'), { file: 'a.pdb', width: '300px' });
		for (const width of ['5%', '120%', '20px', '3000px', 'wide', '50']) {
			assert.match(parseBlock(`file: a.pdb\nwidth: ${width}`) as string, /Write 50-2000px or 10-100%/, width);
		}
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
		const toggle = Setting.drawn.find((s) => s.name === 'Enable structure tab')?.toggles[0];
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

/*
 * Browser stand-ins: a ResizeObserver that reports an element once when
 * observed, as browsers do, and animation frames.
 */
const observers: { callback: () => void; on: boolean }[] = [];
const resizeAll = () => observers.forEach((o) => o.on && o.callback());
(globalThis as Record<string, unknown>).ResizeObserver = class {
	private readonly entry: { callback: () => void; on: boolean };
	constructor(callback: () => void) {
		this.entry = { callback, on: true };
		observers.push(this.entry);
	}
	observe() {
		queueMicrotask(() => this.entry.on && this.entry.callback());
	}
	disconnect() {
		this.entry.on = false;
	}
};
(globalThis as Record<string, unknown>).window = {
	requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
};
/** Let pending reads, observers and frames run. */
const settle = async () => {
	for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('settings changes reach viewers already on screen', () => {
	/** An element that records what the code does to it. */
	interface FakeEl {
		isConnected: boolean;
		offsetWidth: number;
		offsetHeight: number;
		closest(selector: string): unknown;
		onNodeInserted(): () => void;
		css: Record<string, string>;
		children: FakeEl[];
		text: string;
		addClass(): void;
		addEventListener(): void;
		prepend(): void;
		toggle(): void;
		setCssProps(props: Record<string, string>): void;
		empty(): void;
		createDiv(opts?: unknown): FakeEl;
		remove(): void;
	}
	/** The pane the blocks are in. */
	const pane = { clientHeight: 800 };
	const paneResized = resizeAll;
	function fakeEl(parent?: FakeEl): FakeEl {
		const el: FakeEl = {
			isConnected: true,
			offsetWidth: 600,
			offsetHeight: 400,
			closest: (selector) => (selector === '.cm-embed-block' ? null : pane),
			onNodeInserted: () => () => {},
			css: {},
			children: [],
			text: '',
			addClass() {},
			addEventListener() {},
			prepend() {},
			toggle() {},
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
		backgrounds: (string | null)[];
		resizes: number;
		disposed: boolean;
	}
	const drawn: Drawn[] = [];
	const fakeViewer = (backend: string) => ({
		createRenderer: (container: FakeEl) => {
			const d: Drawn = { backend, styles: [], backgrounds: [], resizes: 0, disposed: false };
			drawn.push(d);
			return {
				load: async () => {},
				setStyle: (style: string) => d.styles.push(style),
				setBackground: (color: string | null) => d.backgrounds.push(color),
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
			await settle();
			return el;
		};
		const plain = await block('file: a.pdb');
		const sticks = await block('file: b.pdb\nstyle: stick');
		Setting.drawn = [];
		drawDefinitions(mod.settingDefinitions());
		const row = (name: string) => Setting.drawn.find((s) => s.name === name);
		const off = () => p.modules.setEnabled(mod, false);
		return { mod, plain, sticks, row, off, block };
	}

	test('the height changes in place, without drawing again', async () => {
		const { plain, sticks, row, off } = await setUp();
		const input = row('Viewer size')?.texts[1]?.inputEl as unknown as { force(value: string): void };
		input.force('650'); // within Range: 50-1000
		await settle();
		for (const el of [plain, sticks]) assert.equal(el.css['--master-plugin-molecule-height'], '650px');
		assert.equal(drawn.length, 2, 'no new viewers');
		assert.deepEqual(drawn.map((d) => d.resizes), [1, 1]);
		await off();
	});

	const heightOf = (el: FakeEl) => el.css['--master-plugin-molecule-height'];
	type Row = Setting | undefined;
	/** A row's latest boxes: its last one, and (with two) the one before. */
	const box = (row: Row) => row?.texts.at(-1)?.inputEl as unknown as FakeInput;
	const firstBox = (row: Row) => row?.texts.at(-2)?.inputEl as unknown as FakeInput;

	test('switching the height to % uses the pane height, and switching back restores the px value', async () => {
		const { mod, plain, row, off } = await setUp();
		const height = row('Viewer size');
		assert.deepEqual(height?.descLines, ['Width range: 50-2000', 'Height range: 50-1000']);
		await height?.dropdowns[0]?.changed?.('%');
		assert.equal(mod.settings.heightUnit, '%');
		assert.deepEqual(height?.descLines, ['Width range: 10-100', 'Height range: 10-100'], 'the lines follow the unit, in order');
		assert.equal(box(height).value, '50');
		assert.ok((height?.texts[1]?.inputEl as unknown as FakeInput).removed, 'the px box is gone');
		await settle();
		assert.equal(heightOf(plain), '400px', '50% of an 800 px pane');

		box(height).force('25');
		await settle();
		assert.equal(heightOf(plain), '200px');
		pane.clientHeight = 1200;
		paneResized();
		assert.equal(heightOf(plain), '300px', 'follows the pane');

		await height?.dropdowns[0]?.changed?.('px');
		assert.deepEqual(height?.descLines, ['Width range: 50-2000', 'Height range: 50-1000']);
		assert.equal(box(height).value, '400', 'the px value was kept');
		await settle();
		assert.equal(heightOf(plain), '400px');
		assert.equal(mod.settings.heightPercent, 25, 'the % value was kept');
		pane.clientHeight = 500;
		paneResized();
		assert.equal(heightOf(plain), '400px', 'px ignores the pane');
		await off();
	});

	test('Viewer size: Width then Height, named by tooltips, then one unit for both', () => {
		const settings = { ...DEFAULTS };
		Setting.drawn = [];
		drawDefinitions(macromoleculeViewerSettingDefinitions(settings, async () => {}));
		const size = Setting.drawn.find((s) => s.name === 'Viewer size');
		const [width, height] = size?.texts ?? [];
		assert.equal(size?.dropdowns.length, 1);
		assert.deepEqual(size?.dropdowns[0]?.placedBefore, [width?.inputEl, height?.inputEl]);
		assert.deepEqual([width, height].map((t) => (t?.inputEl as unknown as { tooltip: string }).tooltip), ['Width', 'Height']);
		assert.equal(Setting.drawn.some((s) => s.name === 'Viewer height' || s.name === 'Viewer width'), false, 'one row');
	});

	test("the tab's height, beside its switch, leaves the blocks alone", async () => {
		const { mod, plain, row, off } = await setUp();
		const tab = row('Enable structure tab');
		assert.deepEqual(tab?.descLines, ['Range: 50-1000']);
		box(tab).force('700');
		await tab?.dropdowns[0]?.changed?.('%');
		await settle();
		assert.deepEqual([mod.settings.tabHeight, mod.settings.tabHeightUnit, mod.settings.height], [700, '%', 400]);
		assert.equal(heightOf(plain), '400px');
		assert.deepEqual(drawn.map((d) => d.resizes), [0, 0], 'no block resized');
		await off();
	});

	test("the Viewer size width reaches blocks without their own width line", async () => {
		const { mod, plain, row, off, block } = await setUp();
		const narrow = await block('file: c.pdb\nwidth: 300px');
		const widthOf = (el: FakeEl) => el.css['--master-plugin-molecule-width'];
		assert.deepEqual([widthOf(plain), widthOf(narrow)], ['700px', '300px']);
		const width = row('Viewer size');
		firstBox(width).force('800');
		await settle();
		assert.equal(mod.settings.width, 800);
		assert.deepEqual([widthOf(plain), widthOf(narrow)], ['800px', '300px']);
		await width?.dropdowns[0]?.changed?.('%');
		assert.deepEqual(width?.descLines, ['Width range: 10-100', 'Height range: 10-100']);
		assert.deepEqual([firstBox(width).value, box(width).value], ['100', '50'], "each size's % value");
		await settle();
		assert.deepEqual([widthOf(plain), widthOf(narrow)], ['100%', '300px'], "the block's own width line keeps its unit");
		await off();
	});

	test('a saved % height draws at that share of the pane', async () => {
		const { plain, row, off } = await setUp({ heightUnit: '%', heightPercent: 75 });
		assert.equal(heightOf(plain), '600px');
		assert.equal(box(row('Viewer size')).value, '75');
		await off();
	});

	test('the background is transparent by default and changes in place, picker shown only for Color', async () => {
		const { mod, row, off } = await setUp();
		assert.deepEqual(drawn.map((d) => d.backgrounds), [[null], [null]]);
		const background = row('Viewer background');
		const picker = background?.colorPickers[0];
		assert.equal(picker?.visible, false, 'hidden while Transparent');
		await background?.dropdowns[0]?.changed?.('color');
		assert.equal(picker?.visible, true);
		await picker?.changed?.('#203040');
		assert.deepEqual([mod.settings.background, mod.settings.backgroundColor], ['color', '#203040']);
		assert.deepEqual(drawn.map((d) => d.backgrounds), [[null, '#ffffff', '#203040'], [null, '#ffffff', '#203040']]);
		await background?.dropdowns[0]?.changed?.('transparent');
		assert.equal(picker?.visible, false);
		assert.equal(drawn.length, 2, 'no redraw');
		assert.deepEqual(drawn.map((d) => d.resizes), [0, 0]);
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
		const listeners = new Set<unknown>();
		fake.app.metadataCache = {
			resolvedLinks: {},
			on: (_name: string, callback: unknown) => {
				listeners.add(callback);
				return { off: () => listeners.delete(callback) };
			},
		};
		fake.app.vault = { on: () => ({}) };
		const leaf = {
			app: fake.app,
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
		assert.equal(listeners.size, 0, 'the backlinks stop listening for link changes');
		assert.equal(p.tabs.length, 0);
		assert.equal(registered(), false);
	});
});

describe('older saved settings', () => {
	test("width and height share the saved height's unit; the old width unit is dropped", () => {
		const fake = fakeApp();
		(fake.app.workspace as Record<string, unknown>).trigger = () => {};
		const saved = { widthUnit: 'px', width: 600, heightUnit: '%', heightPercent: 50 };
		const p = fakePlugin({ enabled: true, modules: { [ID]: { enabled: false, settings: saved } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		assert.deepEqual([mod.settings.heightUnit, mod.settings.width, mod.settings.widthPercent], ['%', 600, 100]);
		assert.equal('widthUnit' in mod.settings, false);
	});

	test('load with the height in px, unchanged', () => {
		const fake = fakeApp();
		(fake.app.workspace as Record<string, unknown>).trigger = () => {};
		const p = fakePlugin({ enabled: true, modules: { [ID]: { enabled: false, settings: { height: 1500, style: 'stick' } } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		assert.deepEqual(
			[mod.settings.heightUnit, mod.settings.height, mod.settings.heightPercent, mod.settings.style, mod.settings.holdToZoom, mod.settings.embeds],
			['px', 1500, 50, 'stick', false, false],
			'a height past the new limit is kept until the box is edited',
		);
		assert.deepEqual(
			[mod.settings.tabHeightUnit, mod.settings.tabHeight, mod.settings.tabHeightPercent, mod.settings.width, mod.settings.widthPercent, mod.settings.background],
			['px', 400, 50, 700, 100, 'transparent'],
			'the tab height and width start at the look they had before they were settings',
		);
	});
});

describe('backlinks in the structure tab', () => {
	/** A file as the vault gives it. */
	const file = (path: string) => ({ path, basename: path.replace(/^.*\//, '').replace(/\.[^.]*$/, '') });
	const structure = file('proteins/sh2.pdb');
	const notes = { b: file('Binding.md'), a: file('Assay.md'), other: file('Other.md') };
	/** A link as Obsidian's cache gives it; an embed's range includes its "!". */
	const ref = (link: string, offset: number, line = 0, embed = false) => ({
		link,
		original: `${embed ? '!' : ''}[[${link}]]`,
		position: {
			start: { line, col: 0, offset },
			end: { line, col: 0, offset: offset + link.length + (embed ? 5 : 4) },
		},
	});
	const texts: Record<string, string> = {
		'Binding.md': 'Uses [[sh2.pdb]] here.\nAnd again ![[sh2.pdb]] at the end.',
		'Assay.md': 'See [[sh2.pdb#chain A]].',
		'Other.md': 'Links to [[other.pdb]].',
	};
	const caches: Record<string, unknown> = {
		'Binding.md': { links: [ref('sh2.pdb', 5)], embeds: [ref('sh2.pdb', 33, 1, true)] },
		'Assay.md': { links: [ref('sh2.pdb#chain A', 4)] },
		'Other.md': { links: [ref('other.pdb', 9)] },
	};
	const opened: { path: string; line?: number; newTab: boolean }[] = [];
	const app = {
		vault: {
			getFileByPath: (path: string) => Object.values(notes).find((n) => n.path === path) ?? null,
			cachedRead: async (note: { path: string }) => texts[note.path] ?? '',
		},
		metadataCache: {
			resolvedLinks: {
				'Binding.md': { 'proteins/sh2.pdb': 2 },
				'Assay.md': { 'proteins/sh2.pdb': 1 },
				'Other.md': { 'other.pdb': 1 },
			},
			getFileCache: (note: { path: string }) => caches[note.path],
			getFirstLinkpathDest: (linkpath: string) => (linkpath === 'sh2.pdb' ? structure : null),
		},
		workspace: {
			getLeaf: (newTab: boolean) => ({
				openFile: async (note: { path: string }, state: { eState?: { line?: number } }) =>
					opened.push({ path: note.path, line: state.eState?.line, newTab }),
			}),
		},
	} as never;

	test('finds the notes linking or embedding the file, by name, with each link', () => {
		const found = findBacklinks(app, structure as never);
		assert.deepEqual(
			found.map(({ source, refs }) => [source.path, refs.length]),
			[
				['Assay.md', 1],
				['Binding.md', 2],
			],
		);
	});

	test('a snippet is the line around the link, split at the link', () => {
		const text = texts['Binding.md'] ?? '';
		assert.deepEqual(snippet(text, ref('sh2.pdb', 5) as never), ['Uses ', '[[sh2.pdb]]', ' here.']);
		assert.deepEqual(snippet(text, ref('sh2.pdb', 33, 1, true) as never), ['And again ', '![[sh2.pdb]]', ' at the end.']);
		const long = `${'x'.repeat(300)}[[sh2.pdb]]${'y'.repeat(300)}`;
		const [before, , after] = snippet(long, ref('sh2.pdb', 300) as never);
		assert.deepEqual([before.length, after.length], [100, 100], 'cut to 100 characters each side');
	});

	test('shows Linked mentions like Obsidian, and opens a note where it links', async () => {
		const parent = new FakeElement();
		const section = new BacklinksSection(parent as never, app);
		await section.show(structure as never);
		assert.equal(parent.find('.tree-item-flair')?.text, '3', 'three links, as Obsidian counts');
		const results = parent.findAll('search-result');
		assert.deepEqual(
			results.map((r) => r.find('.tree-item-inner')?.text),
			['Assay', 'Binding'],
		);
		const matches = parent.findAll('search-result-file-match');
		assert.deepEqual(
			matches.map((m) => m.textContent),
			['See [[sh2.pdb#chain A]].', 'Uses [[sh2.pdb]] here.', 'And again ![[sh2.pdb]] at the end.'],
		);
		opened.length = 0;
		matches[2]?.click({});
		results[0]?.find('.search-result-file-title')?.click({ metaKey: true });
		assert.deepEqual(opened, [
			{ path: 'Binding.md', line: 1, newTab: false },
			{ path: 'Assay.md', line: undefined, newTab: true },
		]);
	});

	test('says when nothing links to the file, and collapses', async () => {
		const parent = new FakeElement();
		const section = new BacklinksSection(parent as never, app);
		await section.show(file('lonely.pdb') as never);
		assert.equal(parent.find('.tree-item-flair')?.text, '0');
		assert.equal(parent.find('.search-empty-state')?.text, 'No backlinks found.');
		const header = parent.find('.backlink-pane')?.children[0];
		header?.click();
		assert.ok(header?.hasClass('is-collapsed'));
		assert.ok(parent.find('.search-result-container')?.hidden);
		header?.click();
		assert.equal(parent.find('.search-result-container')?.hidden, false);
	});
});

describe('the viewer fits the structure once it has its size', () => {
	/** Viewer files whose renderer records loads (each load fits the structure) and resizes. */
	function recordingFiles(startHeight = 400) {
		const calls: string[] = [];
		const containers: FakeElement[] = [];
		const files = {
			load: async () => ({
				createRenderer: (container: FakeElement) => {
					container.offsetHeight = startHeight;
					containers.push(container);
					return {
						load: async () => void calls.push(`fit at ${container.offsetWidth}x${container.offsetHeight}`),
						setStyle: () => {},
						setBackground: () => {},
						resize: () => void calls.push('resize'),
						dispose: () => container.remove(),
					};
				},
			}),
		} as never;
		return { files, calls, containers };
	}

	test('not before the viewer has a size', async () => {
		// Not laid out yet, like a tab that isn't shown.
		const { files, calls, containers } = recordingFiles(0);
		const stage = new FakeElement();
		const drawing = new StructureDrawing(stage as never, files, () => DEFAULTS);
		const drawn = drawing.draw({ data: 'ATOM', format: 'pdb' }, '3dmol', 'cartoon');
		await new Promise((resolve) => setTimeout(resolve, 0));
		const viewer = containers[0];
		assert.ok(viewer);
		await settle();
		assert.deepEqual(calls, [], 'no fit at zero height');
		viewer.offsetHeight = 500;
		resizeAll();
		await drawn;
		assert.deepEqual(calls, ['fit at 600x500']);
	});

	test('collapsing the backlinks in a tab never resizes the viewer', async () => {
		const { files, calls } = recordingFiles();
		const pdb = { path: 'sh2.pdb', name: 'sh2.pdb', basename: 'sh2', extension: 'pdb' };
		const app = {
			vault: { cachedRead: async () => 'ATOM', getFileByPath: () => null, on: () => ({}) },
			metadataCache: { resolvedLinks: {}, on: () => ({}) },
		};
		const view = new StructureFileView({ app } as never, () => ({ ...DEFAULTS }), new Set(), files);
		view.load();
		await view.onOpen();
		await view.onLoadFile(pdb as never);
		await settle();
		assert.deepEqual(calls, ['fit at 600x400']);
		const header = (view.contentEl as unknown as FakeElement).find('.backlink-pane')?.children[0];
		header?.click();
		header?.click();
		await settle();
		assert.deepEqual(calls, ['fit at 600x400'], 'no resize, no second fit');
	});
});

describe('Hold Cmd to zoom', () => {
	/** Whether a wheel event over a drawn viewer reaches 3Dmol, with the switch `on`. */
	async function reaches3Dmol(on: boolean, keys: { metaKey?: boolean; ctrlKey?: boolean } = {}) {
		const viewers: FakeElement[] = [];
		const files = {
			load: async () => ({
				createRenderer: (container: FakeElement) => {
					viewers.push(container);
					return { load: async () => {}, setStyle() {}, setBackground() {}, resize() {}, dispose: () => container.remove() };
				},
			}),
		} as never;
		const drawing = new StructureDrawing(new FakeElement() as never, files, () => ({ ...DEFAULTS, holdToZoom: on }));
		await drawing.draw({ data: 'ATOM', format: 'pdb' }, '3dmol', 'cartoon');
		let stopped = false;
		viewers[0]?.dispatch('wheel', { ...keys, stopPropagation: () => (stopped = true) });
		return !stopped;
	}

	test('off by default: the wheel always zooms', async () => {
		assert.equal(DEFAULTS.holdToZoom, false);
		assert.ok(await reaches3Dmol(false));
	});

	test('on: the wheel scrolls the page unless Cmd or Ctrl (a pinch) is held', async () => {
		assert.equal(await reaches3Dmol(true), false);
		assert.ok(await reaches3Dmol(true, { metaKey: true }));
		assert.ok(await reaches3Dmol(true, { ctrlKey: true }));
	});

	test('the switch saves the setting', async () => {
		const settings = { ...DEFAULTS };
		Setting.drawn = [];
		drawDefinitions(macromoleculeViewerSettingDefinitions(settings, async () => {}));
		const row = Setting.drawn.find((s) => s.name === 'Hold Cmd to zoom');
		assert.match(String(row?.desc), /zooms only while Cmd or Ctrl is held/);
		await row?.toggles[0]?.changed?.(true);
		assert.equal(settings.holdToZoom, true);
	});
});

describe('the structure tab is laid out like a note', () => {
	const pdb = { path: 'proteins/sh2.pdb', name: 'sh2.pdb', basename: 'sh2', extension: 'pdb', parent: { path: 'proteins', isRoot: () => false } };
	async function open(config: Record<string, unknown> = {}, settings: Partial<typeof DEFAULTS> = {}) {
		const configListeners: ((key: unknown) => void)[] = [];
		const renames: [string, string][] = [];
		const app = {
			vault: {
				cachedRead: async () => 'ATOM',
				getFileByPath: () => null,
				getConfig: (key: string) => config[key],
				on: (name: string, callback: (key: unknown) => void) => {
					if (name === 'config-changed') configListeners.push(callback);
					return {};
				},
			},
			metadataCache: { resolvedLinks: {}, on: () => ({}) },
			fileManager: {
				renameFile: async (file: { path: string }, path: string) => void renames.push([file.path, path]),
			},
		};
		const files = { load: async () => ({ createRenderer: () => ({ load: async () => {}, setStyle() {}, setBackground() {}, resize() {}, dispose() {} }) }) } as never;
		const current = { ...DEFAULTS, ...settings };
		const view = new StructureFileView({ app } as never, () => current, new Set(), files);
		view.file = pdb as never;
		view.load();
		await view.onOpen();
		await view.onLoadFile(pdb as never);
		const el = view.contentEl as unknown as FakeElement;
		const page = el.find('.markdown-preview-view');
		const title = el.find('.inline-title');
		return { view, el, page, title, renames, config, configListeners, current };
	}

	test('title, then the viewer where the text goes, then the backlinks, in the note classes', async () => {
		const { el, title } = await open();
		const sizer = el.find('.markdown-preview-sizer');
		assert.deepEqual(
			sizer?.children.map((c) => [...c.classes].join(' ')),
			['markdown-preview-pusher', 'mod-header mod-ui', 'master-plugin-molecule-stage', 'mod-footer mod-ui'],
		);
		assert.equal(title?.text, 'sh2');
		assert.ok(sizer?.children[3]?.find('.embedded-backlinks'));
	});

	test("the tab's icon is the module's", async () => {
		const { view } = await open();
		assert.equal(view.getIcon(), 'dna');
	});

	test("the inline title leaves the tab header's title alone", async () => {
		const { view, title } = await open();
		const headerTitle = (view as unknown as { titleEl: FakeElement }).titleEl;
		assert.notEqual(headerTitle, title);
		assert.ok(headerTitle.hasClass('view-header-title'));
		assert.equal(headerTitle.text, '', 'Obsidian sets it, not the view');
		await view.onRename(pdb as never);
		assert.equal(headerTitle.text, '');
	});

	test("the viewer has the tab's own height, and follows it", async () => {
		const { view, el, current } = await open({}, { height: 200 });
		const stage = el.find('.master-plugin-molecule-stage');
		assert.equal(stage?.style['--master-plugin-molecule-height'], '400px', 'not the blocks\' 200px');
		let before = { ...current };
		Object.assign(current, { height: 300 });
		view.settingsChanged(before);
		assert.equal(stage?.style['--master-plugin-molecule-height'], '400px');
		before = { ...current };
		Object.assign(current, { tabHeightUnit: '%', tabHeightPercent: 25 });
		view.settingsChanged(before);
		assert.equal(stage?.style['--master-plugin-molecule-height'], '200px', '25% of the 800px page');
		assert.equal(el.find('.markdown-preview-sizer')?.style['--master-plugin-page-end'], '400px', "half the page, like a note's");
	});

	test('follows Readable line length, on by default like Obsidian', async () => {
		assert.ok((await open()).page?.hasClass('is-readable-line-width'));
		const { page, config, configListeners } = await open({ readableLineLength: false });
		assert.equal(page?.hasClass('is-readable-line-width'), false);
		config.readableLineLength = true;
		configListeners.forEach((l) => l('readableLineLength'));
		assert.ok(page?.hasClass('is-readable-line-width'));
	});

	test('renaming from the title renames the file in its folder', async () => {
		const { title, renames } = await open();
		assert.ok(title);
		title.text = 'SH2 domain';
		title.blur();
		await settle();
		assert.deepEqual(renames, [['proteins/sh2.pdb', 'proteins/SH2 domain.pdb']]);
		title.text = 'sh2';
		title.blur();
		await settle();
		assert.equal(renames.length, 1, 'an unchanged name renames nothing');
	});
});
