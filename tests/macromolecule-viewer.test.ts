import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { FakeElement, FakeInput, MarkdownPreviewRenderer, Notice, Setting } from 'obsidian';
import { RENDERERS } from '../src/modules/macromolecule-viewer/renderer';
import { formatOf, readStructure } from '../src/modules/macromolecule-viewer/block';
import { ViewerFiles } from '../src/modules/macromolecule-viewer/viewer-files';
import { registerStructureFileView, StructureFileView } from '../src/modules/macromolecule-viewer/file-view';
import { StructureDrawing } from '../src/modules/macromolecule-viewer/drawing';
import type { ViewerLook } from '../src/modules/macromolecule-viewer/looks';
import { DEFAULT_MACROMOLECULE_VIEWER_SETTINGS as DEFAULTS } from '../src/modules/macromolecule-viewer/settings';
import {
	DEFAULT_MACROMOLECULE_VIEWER_SETTINGS,
	macromoleculeViewerSettingDefinitions,
} from '../src/modules/macromolecule-viewer/settings';
import { drawDefinitions } from './support/draw-definitions';
import { fakeApp, fakePlugin } from './support/fakes';

const ID = 'macromolecule-viewer';

describe('module', () => {
	function plugin(enabled: boolean) {
		const fake = fakeApp();
		const workspace = fake.app.workspace as Record<string, unknown>;
		workspace.trigger = () => {};
		const settings = { embeds: true };
		return fakePlugin({ enabled: true, modules: enabled ? { [ID]: { enabled: true, settings } } : {} }, fake);
	}

	test('is off by default', () => {
		const before = MarkdownPreviewRenderer.postProcessors.size;
		const p = plugin(false);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		assert.equal(p.modules.isRunning(mod), false);
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, before);
	});

	test('has no molecule code block', () => {
		plugin(true);
		assert.equal(Object.hasOwn(MarkdownPreviewRenderer.codeBlockPostProcessors, 'molecule'), false);
	});

	test('can be switched off and on again', async () => {
		const before = MarkdownPreviewRenderer.postProcessors.size;
		const p = plugin(true);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, before + 1, 'the embeds one');
		await p.modules.setEnabled(mod, false);
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, before);
		await p.modules.setEnabled(mod, true);
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, before + 1);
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
		assert.deepEqual(extensions, { pdb: VIEW, ent: VIEW, cif: VIEW, mmcif: VIEW, bcif: VIEW, sdf: VIEW });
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
		assert.deepEqual(extensions, { cif: 'other-plugin', pdb: VIEW, ent: VIEW, mmcif: VIEW, bcif: VIEW, sdf: VIEW });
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
		setText(text: string): void;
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
			setText: (text) => {
				el.text = text;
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
		opacities?: number[];
		resizes: number;
		fits: number;
		centres: string[];
		disposed: boolean;
	}
	const drawn: Drawn[] = [];
	const fakeViewer = (backend: string) => ({
		createRenderer: (container: FakeEl) => {
			const d: Drawn = { backend, styles: [], backgrounds: [], resizes: 0, fits: 0, centres: [], disposed: false };
			drawn.push(d);
			return {
				load: async () => {},
				setStyle: (style: string) => d.styles.push(style),
				draws: () => true,
				setBackground: (color: string | null, opacity: number) => {
					d.backgrounds.push(color);
					d.opacities?.push(opacity);
				},
				resize: () => d.resizes++,
				fit: () => d.fits++,
				setCentre: (centre: string) => d.centres.push(centre),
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
		const block = async (file: string) => {
			const el = fakeEl();
			mod.newViewer(el, { file }, 'note.md').load();
			await settle();
			return el;
		};
		const plain = await block('a.pdb');
		const second = await block('b.pdb');
		Setting.drawn = [];
		drawDefinitions(mod.settingDefinitions());
		const row = (name: string) => Setting.drawn.find((s) => s.name === name);
		const off = () => p.modules.setEnabled(mod, false);
		return { mod, plain, second, row, off };
	}

	test('a loading viewer shows until the file is read; a failed read says so in it', async () => {
		const { mod, off } = await setUp();
		let fail = (_: Error) => {};
		mod.app.vault.cachedRead = () => new Promise((_, reject) => (fail = reject));
		const el = fakeEl();
		mod.newViewer(el, { file: 'c.pdb' }, 'note.md').load();
		await settle();
		const texts = (e: FakeEl): string[] => [e.text, ...e.children.flatMap(texts)].filter(Boolean);
		assert.equal(el.children.length, 1, 'the empty frame, with the spinner');
		assert.deepEqual(texts(el), ['c.pdb'], "the file's name, in the toolbar");
		assert.equal(drawn.length, 2, 'nothing drawn in it yet');
		fail(new Error('gone'));
		await settle();
		assert.equal(el.children.length, 1, 'the frame stays');
		assert.deepEqual(texts(el), ['c.pdb', 'Couldn\'t read "c.pdb": Error: gone']);
		await off();
	});

	test('Centre: 3Dmol\'s own by default, changed in place on every viewer', async () => {
		const { mod, row, off } = await setUp();
		assert.equal(mod.settings.centre, 'atoms');
		const centre = row('Centre');
		assert.deepEqual(Object.keys(centre?.dropdowns[0]?.options ?? {}), ['atoms', 'outline', 'sphere']);
		await centre?.dropdowns[0]?.changed?.('outline');
		await settle();
		assert.equal(mod.settings.centre, 'outline');
		assert.deepEqual(drawn.map((d) => d.centres), [['outline'], ['outline']]);
		assert.equal(drawn.length, 2, 'no new viewers');
		await off();
	});

	test('the height changes in place, without drawing again', async () => {
		const { plain, second, row, off } = await setUp();
		const input = row('Viewer size')?.texts[1]?.inputEl as unknown as { force(value: string): void };
		input.force('650'); // within Range: 50-1000
		await settle();
		for (const el of [plain, second]) assert.equal(el.css['--master-plugin-molecule-height'], '650px');
		assert.equal(drawn.length, 2, 'no new viewers');
		assert.deepEqual(drawn.map((d) => d.resizes), [1, 1]);
		assert.deepEqual(drawn.map((d) => d.fits), [1, 1], 'fitted to the new size');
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

	test("in %, a block keeps its height while its pane is hidden, and has one before it's on the page", async () => {
		const { mod, plain, off } = await setUp({ heightUnit: '%', heightPercent: 50 });
		assert.equal(heightOf(plain), '400px');
		pane.clientHeight = 0; // the other mode's pane, or a background tab
		paneResized();
		assert.equal(heightOf(plain), '400px', 'kept, so switching modes scrolls to the right place');

		mod.app.workspace.getActiveViewOfType = () => ({ contentEl: { clientHeight: 600 } });
		const offPage = fakeEl();
		offPage.closest = () => null;
		mod.newViewer(offPage, { file: 'c.pdb' }, 'note.md').load();
		assert.equal(heightOf(offPage), '300px', "50% of the active note's pane");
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

	test('the tab switch has no height box: the viewer fills the tab', async () => {
		const { row, off } = await setUp();
		const tab = row('Enable structure tab');
		assert.deepEqual([tab?.descLines, tab?.dropdowns.length, tab?.toggles.length], [[], 0, 1]);
		await off();
	});

	test('the Viewer size width reaches every viewer', async () => {
		const { mod, plain, second, row, off } = await setUp();
		const widthOf = (el: FakeEl) => el.css['--master-plugin-molecule-width'];
		assert.deepEqual([widthOf(plain), widthOf(second)], ['700px', '700px']);
		const width = row('Viewer size');
		firstBox(width).force('800');
		await settle();
		assert.equal(mod.settings.width, 800);
		assert.deepEqual([widthOf(plain), widthOf(second)], ['800px', '800px']);
		await width?.dropdowns[0]?.changed?.('%');
		assert.deepEqual(width?.descLines, ['Width range: 10-100', 'Height range: 10-100']);
		assert.deepEqual([firstBox(width).value, box(width).value], ['100', '50'], "each size's % value");
		await settle();
		assert.deepEqual([widthOf(plain), widthOf(second)], ['100%', '100%']);
		await off();
	});

	test('a saved % height draws at that share of the pane', async () => {
		const { plain, row, off } = await setUp({ heightUnit: '%', heightPercent: 75 });
		assert.equal(heightOf(plain), '600px');
		assert.equal(box(row('Viewer size')).value, '75');
		await off();
	});

	test('the Background switch is off (transparent) by default and changes in place, picker shown only while on', async () => {
		const { mod, row, off } = await setUp();
		assert.deepEqual(drawn.map((d) => d.backgrounds), [[null], [null]]);
		const background = row('Background');
		const picker = background?.colorPickers[0];
		assert.equal(background?.toggles[0]?.value, false);
		assert.equal(picker?.visible, false, 'hidden while off');
		await background?.toggles[0]?.changed?.(true);
		assert.equal(picker?.visible, true);
		await picker?.changed?.('#203040');
		assert.deepEqual([mod.settings.background, mod.settings.backgroundColor], ['color', '#203040']);
		assert.deepEqual(drawn.map((d) => d.backgrounds), [[null, '#ffffff', '#203040'], [null, '#ffffff', '#203040']]);
		await background?.toggles[0]?.changed?.(false);
		assert.equal(mod.settings.background, 'transparent');
		assert.equal(picker?.visible, false);
		assert.equal(drawn.length, 2, 'no redraw');
		assert.deepEqual(drawn.map((d) => d.resizes), [0, 0]);
		await off();
	});

	test('the opacity box sets the colour opacity in place, shown only while on', async () => {
		const { mod, row, off } = await setUp();
		const background = row('Background');
		const opacity = box(background);
		assert.equal(opacity.visible, false);
		assert.deepEqual(background?.descLines, ['Range: 0-100']);
		await background?.toggles[0]?.changed?.(true);
		assert.equal(opacity.visible, true);
		const opacities: number[] = [];
		for (const d of drawn) d.opacities = opacities;
		opacity.force('40');
		await settle();
		assert.equal(mod.settings.backgroundOpacity, 40);
		assert.deepEqual(opacities, [0.4, 0.4]);
		assert.equal(drawn.length, 2, 'no redraw');
		await off();
	});

	test('a saved colour background shows the switch on', async () => {
		const { row, off } = await setUp({ background: 'color' });
		assert.equal(row('Background')?.toggles[0]?.value, true);
		assert.equal(row('Background')?.colorPickers[0]?.visible, true);
		await off();
	});

	test('the default style reaches every viewer', async () => {
		const { row, off } = await setUp();
		await row('Default style')?.dropdowns[0]?.changed?.('sphere');
		assert.deepEqual(drawn.map((d) => d.styles), [['cartoon', 'sphere'], ['cartoon', 'sphere']]);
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
		assert.deepEqual(drawn.slice(2).map((d) => d.styles), [['cartoon'], ['cartoon']]);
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

	/** Open a structure tab, then stop: Obsidian turning the plugin off ('user'), Reload ('reload'), or the module's switch ('module'). How often the tab closed. */
	async function stopWithTabOpen(how: 'user' | 'reload' | 'module') {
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
			if (how === 'module') await p.modules.setEnabled(p.modules.all.find((m: { id: string }) => m.id === ID), false);
			else {
				p._userDisabled = how === 'user';
				p.unload();
			}
			await new Promise((resolve) => setTimeout(resolve, 0));
		} finally {
			console.error = consoleError;
		}
		assert.deepEqual(errors, []);
		if (how !== 'module') assert.equal(p.tabs.length, 0);
		return closes;
	}

	test('turning the plugin off closes a structure tab once, cleanly', async () => {
		assert.equal(await stopWithTabOpen('user'), 1);
	});

	test('Reload leaves the tab open for Obsidian to reopen', async () => {
		assert.equal(await stopWithTabOpen('reload'), 0);
	});

	test("switching the module off closes the tab", async () => {
		assert.equal(await stopWithTabOpen('module'), 1);
	});
});

describe('ghost tabs after Reload', () => {
	test("ghost tabs show the file's icon and name when the view is back, and are left to Obsidian; a later ghost is reopened", async () => {
		const handlers = new Map<string, () => void>();
		const reopened: string[] = [];
		const ghostView = () => ({ getIcon: () => 'lucide-ghost', getDisplayText: () => 'master-plugin-structure' });
		const leaf = (name: string, view: { getIcon(): string; getDisplayText(): string }, more: Record<string, unknown> = {}) => ({
			view,
			isDeferred: false,
			getViewState: () => ({ type: 'master-plugin-structure', state: { file: name } }),
			setViewState: (state: unknown) => (reopened.push(JSON.stringify(state)), Promise.resolve()),
			...more,
		});
		const ghost = leaf('ghost.pdb', ghostView());
		const late = leaf('late.pdb', Object.create(StructureFileView.prototype));
		const leaves = [
			ghost,
			late,
			leaf('background.pdb', ghostView(), { isDeferred: true }),
			leaf('rebuilding.pdb', ghostView(), { working: true }),
		];
		let shownWhenRegistered = '';
		const fake = fakeApp();
		Object.assign(fake.app.workspace as object, {
			getLeavesOfType: (type: string) => (type === 'master-plugin-structure' ? leaves : []),
			on: (name: string, handler: () => void) => (handlers.set(name, handler), name),
			offref: (ref: string) => handlers.delete(ref),
			detachLeavesOfType: () => {},
		});
		Object.assign(fake.app, {
			vault: { getFileByPath: (path: string) => ({ path, basename: path.replace(/\.pdb$/, '') }) },
			viewRegistry: {
				registerView() {
					shownWhenRegistered = `${ghost.view.getIcon()} ${ghost.view.getDisplayText()}`;
				},
				unregisterView() {},
				registerExtensions() {},
				unregisterExtensions() {},
			},
		});
		const undo = registerStructureFileView(fake.app as never, () => DEFAULTS, new Set(), {} as never, async () => {}, () => true);
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.equal(shownWhenRegistered, 'dna ghost');
		assert.deepEqual(reopened, [], "Obsidian's own rebuild reopens the ghost");
		// Obsidian's rebuild of the tab ended before its earlier one: through an empty view, as the same type only updates the view.
		late.view = ghostView();
		handlers.get('layout-change')?.();
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.deepEqual(reopened, ['{"type":"empty"}', '{"type":"master-plugin-structure","state":{"file":"late.pdb"}}']);
		undo();
		assert.equal(handlers.size, 0);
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
			[mod.settings.width, mod.settings.widthPercent, mod.settings.background],
			[700, 100, 'transparent'],
			'the width starts at the look it had before it was a setting',
		);
	});

	test('saved Standard and Image looks, removed, load as PDF; Note is kept', () => {
		const fake = fakeApp();
		(fake.app.workspace as Record<string, unknown>).trigger = () => {};
		const lookAfterLoad = (look: string) => {
			const p = fakePlugin({ enabled: true, modules: { [ID]: { enabled: false, settings: { look } } } }, fake);
			return p.modules.all.find((m: { id: string }) => m.id === ID).settings.look;
		};
		assert.deepEqual(['standard', 'image', 'note'].map(lookAfterLoad), ['pdf', 'pdf', 'note']);
	});

	test('drop the Structure tab height, which the tab no longer has', () => {
		const fake = fakeApp();
		(fake.app.workspace as Record<string, unknown>).trigger = () => {};
		const saved = { openFiles: true, tabHeightUnit: '%', tabHeight: 700, tabHeightPercent: 25 };
		const p = fakePlugin({ enabled: true, modules: { [ID]: { enabled: false, settings: saved } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		assert.equal(mod.settings.openFiles, true);
		for (const key of ['tabHeightUnit', 'tabHeight', 'tabHeightPercent']) assert.equal(key in mod.settings, false, key);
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
						draws: () => true,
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

});

describe('viewer looks', () => {
	const classesOf = (el: FakeElement) => el.children.map((c) => [...c.classes].join(' '));
	/** The classes of what a drawing in `look` puts in its element and, if framed, in the frame. */
	async function drawn(look: ViewerLook) {
		const renderer = { load: async () => {}, setStyle() {}, draws: () => true, setBackground() {}, resize() {}, dispose() {} };
		const files = { load: async () => ({ createRenderer: () => renderer }) } as never;
		const el = new FakeElement();
		await new StructureDrawing(el as never, files, () => ({ ...DEFAULTS, look })).draw({ data: 'ATOM', format: 'pdb' }, '3dmol', 'cartoon');
		return [classesOf(el), classesOf(el.children[0]!)];
	}

	test('every look frames the viewer like a PDF, with the toolbar', async () => {
		const framed = [['master-plugin-molecule-frame mod-pdf'], ['master-plugin-molecule-toolbar', 'master-plugin-molecule-viewer']];
		for (const look of ['pdf', 'note'] as const) assert.deepEqual(await drawn(look), framed, look);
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
					return { load: async () => {}, setStyle() {}, draws: () => true, setBackground() {}, resize() {}, dispose: () => container.remove() };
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

	test('a Cmd+drag reaches 3Dmol as a Ctrl+drag, which pans', async () => {
		const viewers: FakeElement[] = [];
		const files = {
			load: async () => ({
				createRenderer: (container: FakeElement) => {
					viewers.push(container);
					return { load: async () => {}, setStyle() {}, draws: () => true, setBackground() {}, resize() {}, dispose: () => container.remove() };
				},
			}),
		} as never;
		const drawing = new StructureDrawing(new FakeElement() as never, files, () => DEFAULTS);
		await drawing.draw({ data: 'ATOM', format: 'pdb' }, '3dmol', 'cartoon');
		const move = (keys: { metaKey?: boolean }) => {
			const evt = { metaKey: false, ctrlKey: false, ...keys };
			viewers[0]?.dispatch('mousemove', evt);
			return evt.ctrlKey;
		};
		assert.equal(move({ metaKey: true }), true);
		assert.equal(move({}), false);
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

describe("the structure tab is laid out like Obsidian's PDF view", () => {
	const pdb = { path: 'proteins/sh2.pdb', name: 'sh2.pdb', basename: 'sh2', extension: 'pdb' };
	async function open(
		load: () => Promise<unknown> = async () => ({ createRenderer: () => ({ load: async () => {}, setStyle() {}, draws: () => true, setBackground() {}, resize() {}, dispose() {} }) }),
		look: ViewerLook = 'pdf',
	) {
		const app = { vault: { cachedRead: async () => 'ATOM' }, workspace: { getLeavesOfType: () => [] } };
		const view = new StructureFileView({ app } as never, () => ({ ...DEFAULTS, look }), new Set(), { load } as never, async () => {});
		view.file = pdb as never;
		view.load();
		await view.onOpen();
		await view.onLoadFile(pdb as never);
		return { view, el: view.contentEl as unknown as FakeElement };
	}

	test('in the PDF look, the backlinks footer is below the viewer, and goes on redraw', async () => {
		const { view, el } = await open(undefined, 'pdf');
		const classes = () => el.children.map((c) => [...c.classes].join(' '));
		const footer = 'markdown-source-view cm-s-obsidian mod-cm6 is-live-preview';
		assert.deepEqual(classes(), ['master-plugin-molecule-page', footer]);
		assert.deepEqual(el.children[0]!.children.map((c) => [...c.classes].join(' ')), ['master-plugin-molecule-frame mod-pdf']);
		await view.onLoadFile(pdb as never);
		assert.deepEqual(classes(), ['master-plugin-molecule-page', footer], 'not doubled');
	});

	test('the tab reports its scroll, and a scroll given back while drawing is applied once drawn (Reload)', async () => {
		const { view, el } = await open();
		(el as unknown as { scrollTop: number }).scrollTop = 250;
		assert.equal(view.getEphemeralState().scroll, 250);

		let finishDrawing = () => {};
		let started = () => {};
		const loadStarted = new Promise<void>((resolve) => (started = resolve));
		const renderer = { load: () => new Promise<void>((resolve) => ((finishDrawing = resolve), started())), setStyle() {}, draws: () => true, setBackground() {}, resize() {}, dispose() {} };
		const app = { vault: { cachedRead: async () => 'ATOM' }, workspace: { getLeavesOfType: () => [] } };
		const rebuilt = new StructureFileView({ app } as never, () => ({ ...DEFAULTS, look: 'pdf' }), new Set(), { load: async () => ({ createRenderer: () => renderer }) } as never, async () => {});
		rebuilt.file = pdb as never;
		rebuilt.load();
		await rebuilt.onOpen();
		const loading = rebuilt.onLoadFile(pdb as never);
		await loadStarted;
		rebuilt.setEphemeralState({ scroll: 250 });
		const rebuiltEl = rebuilt.contentEl as unknown as { scrollTop?: number };
		assert.notEqual(rebuiltEl.scrollTop, 250, 'not yet: nothing to scroll while drawing');
		finishDrawing();
		await loading;
		assert.equal(rebuiltEl.scrollTop, 250);
	});

	test("the looks get their own group in the tab's menu, above the view options", async () => {
		const { view } = await open();
		const items: { section?: string; title?: string }[] = [];
		const item = {
			setSection(section: string) { items.at(-1)!.section = section; return item; },
			setTitle(title: string) { items.at(-1)!.title = title; return item; },
			setChecked: () => item,
			onClick: () => item,
		};
		// Obsidian's sections for the more-options menu (1.15.1).
		const menu = {
			sections: ['close', 'pane', 'open', 'action', 'find', 'info', 'info.copy', 'view', 'view.linked', 'system', '', 'danger'],
			addItem(make: (i: typeof item) => void) { items.push({}); make(item); return menu; },
		};
		view.onPaneMenu(menu as never, 'more-options');
		assert.deepEqual(items.map((i) => i.title), ['PDF look', 'Note look']);
		const section = items[0]!.section!;
		assert.ok(items.every((i) => i.section === section) && section !== 'view');
		assert.equal(menu.sections.indexOf(section), menu.sections.indexOf('view') - 1);
	});

	test("the tab's icon is the module's", async () => {
		const { view } = await open();
		assert.equal(view.getIcon(), 'dna');
	});

	test("the tab header's title is Obsidian's", async () => {
		const { view } = await open();
		const headerTitle = (view as unknown as { titleEl: FakeElement }).titleEl;
		assert.ok(headerTitle.hasClass('view-header-title'));
		assert.equal(headerTitle.text, '', 'Obsidian sets it, not the view');
	});

	test("Obsidian's loading spinner shows until the structure is drawn", async () => {
		const { el, view } = await open();
		const all = (e: FakeElement): FakeElement[] => [e, ...e.children.flatMap(all)];
		assert.ok(all(el).some((e) => e.hasClass('master-plugin-molecule-viewer')));
		assert.equal(all(el).some((e) => e.hasClass('loader-spinner')), false, 'gone once drawn');
		assert.deepEqual(all(el).filter((e) => e.hasClass('master-plugin-molecule-toolbar-title')).map((e) => e.text), [view.file!.name], 'the file name in the toolbar, as in an embed');
	});

	test('says why a structure couldn\'t be shown', async () => {
		const { el } = await open(async () => {
			throw new Error('broken');
		});
		const page = el.children[0]!;
		const frame = page.children[0]!;
		assert.ok(frame.hasClass('master-plugin-molecule-frame'), 'in the page, above the footer: the viewer stays, with the toolbar');
		const viewer = frame.children.find((c) => c.hasClass('master-plugin-molecule-viewer'));
		assert.deepEqual(viewer?.children.map((c) => [[...c.classes].join(' '), c.text]), [['master-plugin-molecule-error', "Couldn't show the structure: Error: broken"]], 'the message in place of the spinner');
	});
});

describe('BinaryCIF', () => {
	test('a .bcif file is read as bytes, other structure files as text', async () => {
		const app = { vault: { readBinary: async () => new Uint8Array([1, 2]).buffer, cachedRead: async () => 'ATOM' } };
		const bcif = { extension: 'bcif' } as never;
		assert.equal(formatOf(bcif), 'bcif');
		assert.deepEqual(await readStructure(app as never, bcif, 'bcif'), new Uint8Array([1, 2]));
		assert.equal(await readStructure(app as never, { extension: 'cif' } as never, 'mmcif'), 'ATOM');
	});
});

test('a viewer closed before it gets a size stops waiting for one', async () => {
	let loaded = false;
	const renderer = { load: async () => void (loaded = true), setStyle() {}, draws: () => true, setBackground() {}, resize() {}, dispose() {} };
	// In a tab or note not shown yet: nothing in it has a size.
	const hidden = (el: FakeElement): FakeElement => {
		const createDiv = el.createDiv.bind(el);
		el.createDiv = (opts) => hidden(createDiv(opts));
		return Object.assign(el, { offsetWidth: 0, offsetHeight: 0 });
	};
	const hiddenEl = hidden(new FakeElement());
	const drawing = new StructureDrawing(hiddenEl as never, { load: async () => ({ createRenderer: () => renderer }) } as never, () => DEFAULTS);
	const drawing$ = drawing.draw({ data: 'ATOM', format: 'pdb' }, '3dmol', 'cartoon');
	await settle();
	const waiting = observers.at(-1)!;
	assert.ok(waiting.on, 'waiting: a hidden viewer has no size');
	drawing.dispose();
	assert.equal(waiting.on, false, 'stopped');
	await drawing$;
	assert.equal(loaded, false);
});
