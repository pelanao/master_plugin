import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FakeElement, MarkdownPreviewRenderer, MarkdownRenderChild } from 'obsidian';
import { LivePreviewEmbeds, registerEmbeds } from '../src/modules/file-embeds';
import { STRUCTURE_EXTENSIONS } from '../src/modules/macromolecule-viewer/block';
import { addEditorExtension } from '../src/modules/plugin-parts';
import { fakeApp, fakePlugin } from './support/fakes';

const ID = 'macromolecule-viewer';

/** Mutation observers made, so a test can report a change to the page. */
const mutationObservers: { callback: () => void; on: boolean }[] = [];
(globalThis as Record<string, unknown>).MutationObserver = class {
	private readonly entry: { callback: () => void; on: boolean };
	constructor(callback: () => void) {
		this.entry = { callback, on: false };
		mutationObservers.push(this.entry);
	}
	observe(): void {
		this.entry.on = true;
	}
	disconnect(): void {
		this.entry.on = false;
	}
};
const pageChanged = () => mutationObservers.forEach((o) => o.on && o.callback());

/** Vault files by name; links resolve by name. */
const files: Record<string, { path: string; extension: string }> = {
	'sh2.pdb': { path: 'proteins/sh2.pdb', extension: 'pdb' },
	'photo.png': { path: 'photo.png', extension: 'png' },
};
const app = {
	metadataCache: { getFirstLinkpathDest: (name: string) => files[name] ?? null },
	workspace: { trigger() {} },
};

/** An embed as Obsidian writes it: in reading view before it's loaded, in Live Preview as a file name box. */
function embed(parent: FakeElement, src: string, livePreview = false): FakeElement {
	const el = parent.createDiv(livePreview ? 'internal-embed file-embed mod-generic' : 'internal-embed');
	el.attrs.src = src;
	if (livePreview) el.createDiv('file-embed-title');
	return el;
}

/** A viewer that records what it was made for and whether it's loaded. */
function recorder() {
	const made: { el: FakeElement; path: string; sourcePath: string; viewer: MarkdownRenderChild }[] = [];
	const create = (el: HTMLElement, file: { path: string }, sourcePath: string) => {
		const viewer = new MarkdownRenderChild(el);
		made.push({ el: el as unknown as FakeElement, path: file.path, sourcePath, viewer });
		return viewer;
	};
	return { made, kind: { extensions: STRUCTURE_EXTENSIONS, hostClass: 'master-plugin-molecule-embed', create } as never };
}

describe('structure embeds in reading view', () => {
	test('a structure file embed gets a viewer; Obsidian then skips it', () => {
		const { made, kind } = recorder();
		const before = new Set(MarkdownPreviewRenderer.postProcessors);
		const undo = registerEmbeds(app as never, () => () => {}, kind);
		const [postProcessor] = [...MarkdownPreviewRenderer.postProcessors].filter((p) => !before.has(p));
		const section = new FakeElement();
		const pdb = embed(section, 'sh2.pdb#chain');
		pdb.appendText('sh2.pdb'); // the link text Obsidian puts in an embed until it loads it
		const png = embed(section, 'photo.png');
		const children: unknown[] = [];
		(postProcessor as (el: unknown, ctx: unknown) => void)(section, {
			sourcePath: 'note.md',
			addChild: (c: unknown) => children.push(c),
		});
		assert.deepEqual(made.map((m) => [m.path, m.sourcePath]), [['proteins/sh2.pdb', 'note.md']]);
		assert.ok(pdb.hasClass('is-loaded'));
		assert.deepEqual(pdb.children, [made[0]?.el], 'the link text is gone, the viewer in its place');
		assert.equal(png.hasClass('is-loaded'), false, 'other embeds are left to Obsidian');
		assert.deepEqual(children, [made[0]?.viewer]);
		assert.ok(made[0]?.el.hasClass('interactive-child'));
		let bubbled = true;
		made[0]?.el.click({ stopPropagation: () => (bubbled = false) });
		assert.equal(bubbled, false, "a click on the viewer doesn't open the file");
		undo();
		assert.equal(MarkdownPreviewRenderer.postProcessors.has(postProcessor), false);
	});
});

describe('structure embeds in Live Preview', () => {
	function editor() {
		const contentDOM = new FakeElement();
		contentDOM.isPageRoot = true;
		const view = { contentDOM, state: { field: () => ({ file: { path: 'note.md' } }) } };
		return { contentDOM, view };
	}

	test("takes over Obsidian's file name box for a structure file, and gives it back", () => {
		const { made, kind } = recorder();
		const { contentDOM, view } = editor();
		const pdb = embed(contentDOM, 'sh2.pdb', true);
		const png = embed(contentDOM, 'photo.png', true);
		const embeds = new LivePreviewEmbeds(app as never, view as never, kind);
		assert.deepEqual(made.map((m) => [m.path, m.sourcePath, m.viewer._loaded]), [['proteins/sh2.pdb', 'note.md', true]]);
		assert.equal(pdb.hasClass('file-embed'), false, 'no longer styled as a file name box');
		assert.ok(png.hasClass('file-embed'));
		pageChanged();
		assert.equal(made.length, 1, 'taken once');

		embeds.destroy();
		assert.equal(made[0]?.viewer._loaded, false);
		assert.ok(pdb.hasClass('file-embed') && pdb.hasClass('mod-generic'));
		assert.deepEqual(pdb.children.map((c) => [...c.classes].join(' ')), ['file-embed-title'], 'the viewer is gone');
	});

	test('an embed the editor drops frees its viewer; a new one gets one', () => {
		const { made, kind } = recorder();
		const { contentDOM, view } = editor();
		const first = embed(contentDOM, 'sh2.pdb', true);
		const embeds = new LivePreviewEmbeds(app as never, view as never, kind);
		first.remove();
		embed(contentDOM, 'sh2.pdb', true);
		pageChanged();
		assert.deepEqual(made.map((m) => m.viewer._loaded), [false, true]);
		embeds.destroy();
		assert.deepEqual(made.map((m) => m.viewer._loaded), [false, false]);
	});
	test('an embed the editor takes off the page and puts back gets a viewer again', () => {
		const { made, kind } = recorder();
		const { contentDOM, view } = editor();
		const pdb = embed(contentDOM, 'sh2.pdb', true);
		const embeds = new LivePreviewEmbeds(app as never, view as never, kind);
		pdb.remove();
		pageChanged();
		contentDOM.prepend(pdb);
		pageChanged();
		assert.deepEqual(made.map((m) => m.viewer._loaded), [false, true]);
		assert.deepEqual(pdb.children.map((c) => [...c.classes].join(' ')), ['file-embed-title', 'master-plugin-molecule-embed interactive-child'], 'one viewer, the old one gone');
		embeds.destroy();
	});
});

describe('the Show embedded structure files switch', () => {
	function plugin(embeds: boolean) {
		const fake = fakeApp();
		let updates = 0;
		Object.assign(fake.app.workspace as object, { trigger() {}, updateOptions: () => updates++ });
		const p = fakePlugin({ enabled: true, modules: { [ID]: { enabled: true, settings: { embeds } } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
		return { p, mod, updates: () => updates };
	}

	test('off by default: no post-processor, no editor extension', () => {
		const before = MarkdownPreviewRenderer.postProcessors.size;
		const { p, mod } = plugin(false);
		assert.equal(mod.settings.embeds, false);
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, before);
		assert.deepEqual(p.editorExtensions, []);
		p.unload();
	});

	test('on, then the module off (as on Reload): both added, then both removed', async () => {
		const before = MarkdownPreviewRenderer.postProcessors.size;
		const { p, mod, updates } = plugin(true);
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, before + 1);
		const [extensions] = p.editorExtensions as unknown[][];
		assert.equal(extensions?.length, 1);
		await p.modules.setEnabled(mod, false);
		assert.equal(MarkdownPreviewRenderer.postProcessors.size, before);
		assert.equal(extensions?.length, 0);
		assert.equal(updates(), 2, 'editors reread the extensions each time');
		await p.modules.setEnabled(mod, true);
		assert.equal(p.editorExtensions.length, 1, 'the plugin registers its extension array once');
		assert.equal(extensions?.length, 1, 'no duplicate');
		p.unload();
	});
});

describe('addEditorExtension', () => {
	test('registers one array per plugin, and removes just its extension', () => {
		const p = { app: { workspace: { updateOptions() {} } }, registered: [] as unknown[][] };
		const plugin = { ...p, registerEditorExtension: (e: unknown[]) => p.registered.push(e) };
		const a = addEditorExtension(plugin as never, 'a' as never);
		addEditorExtension(plugin as never, 'b' as never);
		assert.equal(p.registered.length, 1);
		a.remove();
		assert.deepEqual(p.registered[0], ['b']);
	});
});
