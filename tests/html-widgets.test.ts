import './support/observer';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement, MarkdownPreviewRenderer, Notice, TFile } from 'obsidian';
import { fileName, pastePage } from '../src/modules/html-widgets/paste';
import { HtmlFileView } from '../src/modules/html-widgets/file-view';
import { SANDBOX, sandboxedDocument } from '../src/modules/html-widgets/sandbox';
import { fakeApp, fakePlugin } from './support/fakes';

const ID = 'html-widgets';

function plugin(enabled: boolean) {
	const file = new TFile('widgets/demo.html');
	const vault = {
		text: '<b>hi</b>',
		handlers: [] as ((file: unknown) => void)[],
		cachedRead: () => Promise.resolve(vault.text),
		on: (_: string, handler: (file: unknown) => void) => {
			vault.handlers.push(handler);
			return { off: () => vault.handlers.splice(vault.handlers.indexOf(handler), 1) };
		},
	};
	const extensions: Record<string, string> = {};
	const views = new Set<string>();
	const detached: string[] = [];
	const fake = fakeApp();
	Object.assign(fake.app.workspace as object, { trigger() {}, detachLeavesOfType: (type: string) => detached.push(type) });
	Object.assign(fake.app, {
		vault,
		metadataCache: { getFirstLinkpathDest: (name: string) => (name === 'demo.html' ? file : null) },
		viewRegistry: {
			registerView: (type: string) => views.add(type),
			unregisterView: (type: string) => views.delete(type),
			registerExtensions: (exts: string[], type: string) => exts.forEach((ext) => (extensions[ext] = type)),
			unregisterExtensions: (exts: string[]) => exts.forEach((ext) => delete extensions[ext]),
		},
	});
	const before = new Set(MarkdownPreviewRenderer.postProcessors);
	const p = fakePlugin({ enabled: true, modules: { [ID]: { enabled, settings: { height: 300 } } } }, fake);
	const mod = p.modules.all.find((m: { id: string }) => m.id === ID);
	const added = () => [...MarkdownPreviewRenderer.postProcessors].filter((processor) => !before.has(processor));
	/** A note with `![[demo.html]]` in reading view, and what it loads. */
	const draw = () => {
		const section = new FakeElement();
		const embedEl = section.createDiv('internal-embed');
		embedEl.attrs.src = 'demo.html';
		const children: { load(): void; unload(): void }[] = [];
		(added()[0] as (el: unknown, ctx: unknown) => void)(section, {
			sourcePath: 'note.md',
			addChild: (child: { load(): void; unload(): void }) => (children.push(child), child.load()),
		});
		const hostEl = embedEl.children[0]!;
		return { hostEl, frame: hostEl.children[0]!, child: children[0]! };
	};
	return { p, mod, file, vault, extensions, views, detached, added, draw };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));
/** Undo one level of attribute escaping. */
const unescape = (text: string) => text.replace(/&quot;/g, '"').replace(/&amp;/g, '&');

test('off by default', () => {
	const { p, mod, added, extensions } = plugin(false);
	assert.equal(p.modules.isRunning(mod), false);
	assert.deepEqual(added(), []);
	assert.deepEqual(extensions, {});
});

test('an embedded file runs in a sandboxed frame, and again when the file changes, until its note closes', async () => {
	const { p, mod, file, vault, draw } = plugin(true);
	const { hostEl, frame, child } = draw();
	await settled();
	assert.equal(frame.attrs.sandbox, 'allow-scripts allow-forms', 'never allow-same-origin');
	assert.equal(frame.style['--master-plugin-widget-height'], '300px');
	assert.match(frame.attrs.srcdoc!, /<b>hi<\/b>/);

	vault.text = '<b>new</b>';
	for (const handler of vault.handlers) handler(new TFile('other.html'));
	await settled();
	assert.match(frame.attrs.srcdoc!, /<b>hi<\/b>/, 'another file changed');
	for (const handler of vault.handlers) handler(file);
	await settled();
	assert.match(frame.attrs.srcdoc!, /<b>new<\/b>/);

	const handlers = vault.handlers.length;
	child.unload();
	assert.equal(hostEl.children.length, 0);
	assert.equal(vault.handlers.length, handlers - 1);
	await p.modules.setEnabled(mod, false);
});

test('switching the module off removes widgets, embeds and tabs; on again adds them once', async () => {
	const { p, mod, extensions, views, detached, added, draw } = plugin(true);
	assert.deepEqual(extensions, { html: 'master-plugin-html', htm: 'master-plugin-html' });
	const { hostEl } = draw();
	await p.modules.setEnabled(mod, false);
	assert.equal(hostEl.children.length, 0);
	assert.deepEqual([added(), extensions, [...views], detached], [[], {}, [], ['master-plugin-html']]);
	await p.modules.setEnabled(mod, true);
	assert.equal(added().length, 1);
	assert.equal(views.size, 1);
	await p.modules.setEnabled(mod, false);
});

test('Reload keeps tabs with HTML files open', () => {
	const { p, detached, views } = plugin(true);
	p.unload();
	assert.deepEqual([detached, [...views]], [[], []]);
});

/** A tab with an HTML file open. */
function openTab(data: string) {
	const app = { workspace: { requestSaveLayout() {}, getLeavesOfType: () => [] }, vault: {} };
	const view = new HtmlFileView({ app } as never);
	view.file = new TFile('demo.html') as never;
	view.load();
	view.setViewData(data);
	const el = view.contentEl as unknown as FakeElement;
	const fake = view as unknown as { saveRequests: number };
	const frameEl = el.children[0]!;
	const [leftEl, titleEl, rightEl] = frameEl.children[0]!.children[0]!.children;
	const button = rightEl!.children[0]!;
	const restart = leftEl!.children[0]!;
	const click = (buttonEl: FakeElement) => buttonEl.click({ stopPropagation() {} });
	const codeEl = frameEl.children[1] as unknown as FakeElement & { value: string; focus(): void };
	codeEl.focus = () => {};
	/** What's below the toolbar, then below the frame. */
	const shown = () => [...frameEl.children.slice(1), ...el.children.slice(1)].filter((child) => !child.hidden).map((child) => [...child.classes][0]);
	const type = (text: string) => ((codeEl.value = text), codeEl.dispatch('input', {}));
	return { view, frameEl, titleEl: titleEl!, codeEl, shown, type, click, button, restart, saves: () => fake.saveRequests };
}
const CODE = ['master-plugin-html-code', 'markdown-source-view'];
const PREVIEW = ['master-plugin-html-widget', 'markdown-source-view'];

test('a tab opens with the preview above the backlinks; its toolbar button switches to the code and back', () => {
	const { view, frameEl, titleEl, codeEl, shown, type, click, button, restart } = openTab('<b>one</b>');
	const widget = () => frameEl.children.find((child) => child.attrs.srcdoc);
	const srcdoc = () => widget()?.attrs.srcdoc ?? '';
	assert.equal(titleEl.text, 'demo.html');
	assert.deepEqual(shown(), PREVIEW);
	assert.equal(widget()!.attrs.sandbox, SANDBOX);
	assert.match(srcdoc(), /<b>one<\/b>/);
	assert.equal(button.tooltip, 'Edit code');
	const before = widget();
	click(restart);
	assert.deepEqual(shown(), PREVIEW);
	assert.notEqual(widget(), before, 'restarted');

	click(button);
	assert.deepEqual(shown(), CODE, 'the widget stops while its code is edited');
	assert.equal(codeEl.value, '<b>one</b>');
	assert.equal(button.tooltip, 'Show preview');
	assert.equal(view.getState().mode, 'source');
	assert.equal(restart.style.visibility, 'hidden', 'nothing to restart');

	type('<b>two</b>');
	click(button);
	assert.deepEqual(shown(), PREVIEW, 'not doubled');
	assert.match(srcdoc(), /<b>two<\/b>/, 'unsaved typing included');
	view.setViewData('<b>three</b>');
	assert.deepEqual(shown(), PREVIEW, 'not doubled when the file changes');
	assert.match(srcdoc(), /<b>three<\/b>/);
	view.clear();
	assert.deepEqual(shown(), [], 'nothing runs once the file is closed');
});

test('a tab reopens as it was (Reload), and another file opens with its preview', async () => {
	const { view, shown } = openTab('x');
	await view.setState({ mode: 'source' }, {} as never);
	assert.deepEqual(shown(), CODE);
	await view.setState({ file: 'other.html' }, {} as never);
	assert.deepEqual(shown(), PREVIEW);
});

test('the wheel scrolls the code, and with Cmd held the tab', () => {
	const { view, codeEl } = openTab('x');
	const el = view.contentEl;
	el.scrollTop = 10;
	let prevented = 0;
	const wheel = (keys: object) => codeEl.dispatch('wheel', { deltaY: 30, preventDefault: () => prevented++, ...keys });
	wheel({});
	assert.deepEqual([el.scrollTop, prevented], [10, 0]);
	wheel({ metaKey: true });
	assert.deepEqual([el.scrollTop, prevented], [40, 1]);
});

test('typing in the code saves it; opening a file does not change it', () => {
	const { view, codeEl, type, saves } = openTab('a\r\nb');
	codeEl.value = 'a\nb'; // what a text box makes of it
	assert.equal(view.getViewData(), 'a\r\nb');
	assert.equal(saves(), 0);
	type('a\nbc');
	assert.equal(view.getViewData(), 'a\nbc');
	assert.equal(saves(), 1);
});

/** Paste `text` at `line` of a note; what it says after, and the files made. */
async function paste(text: string, note = '', line = 0, create = (path: string) => Promise.resolve(new TFile(path))) {
	const files: Record<string, string> = {};
	const inserted: string[] = [];
	let prevented = false;
	const app = {
		vault: { create: (path: string, data: string) => create(path).then((file) => ((files[path] = data), file)) },
		fileManager: {
			getAvailablePathForAttachment: (name: string) => Promise.resolve(`Attachments/${name}`),
			generateMarkdownLink: (file: TFile) => `[[${file.name}]]`,
		},
	};
	const evt = { defaultPrevented: false, clipboardData: { getData: () => text }, preventDefault: () => (prevented = true) };
	const editor = { getValue: () => note, getCursor: () => ({ line, ch: 0 }), replaceSelection: (t: string) => inserted.push(t) };
	pastePage(app as never, evt as never, editor as never, 'note.md');
	await settled();
	return { files, inserted, prevented };
}

/** Finds the title only: enough for what the code uses. */
(globalThis as Record<string, unknown>).DOMParser = class {
	parseFromString = (html: string) => ({ title: /<title>(.*?)<\/title>/.exec(html)?.[1] ?? '' });
};

test('a pasted page is saved as a file named after its title, and embedded', async () => {
	for (const page of ['<!DOCTYPE html>\n<title>Supply demand</title>', '\n<html lang="en"><title>Supply demand</title></html>']) {
		assert.deepEqual(await paste(page), {
			files: { 'Attachments/Supply demand.html': page },
			inserted: ['![[Supply demand.html]]'],
			prevented: true,
		});
	}
	assert.equal(fileName('<title> a/b: [c] #1? </title>'), 'a b c 1.html');
	assert.equal(fileName('<title>..</title>'), 'Widget.html');
	assert.equal(fileName('<p>'), 'Widget.html');
});

test('other text, and a page pasted in a code block, paste as usual', async () => {
	const untouched = { files: {}, inserted: [], prevented: false };
	assert.deepEqual(await paste('<b>bold</b>'), untouched);
	assert.deepEqual(await paste('How <!DOCTYPE html> works'), untouched);
	assert.deepEqual(await paste('<!DOCTYPE html>', '```html\n\n```', 1), untouched);
});

test('a page that cannot be saved is pasted as text', async () => {
	const { inserted } = await paste('<html></html>', '', 0, () => Promise.reject(new Error('disk full')));
	assert.deepEqual(inserted, ['<html></html>']);
	assert.match(Notice.shown.at(-1)!, /disk full/);
});

test('the policy comes before the widget, in both frames, and its HTML cannot end the inner frame', () => {
	const html = '<a title="x">"></iframe>&quot;</a>';
	const outer = sandboxedDocument(html);
	const [, start, srcdoc, end] = /^(.*)<iframe scrolling="no" sandbox="[^"]*" data-html="([^"]*)">(<\/iframe><script>[^<]*<\/script>)$/.exec(outer) ?? [];
	assert.ok(srcdoc && end, 'one attribute holds the whole widget');
	const inner = unescape(srcdoc);
	assert.ok(inner.endsWith(html), 'unchanged');
	assert.ok(outer.includes(`<iframe scrolling="no" sandbox="${SANDBOX}"`));
	for (const doc of [start!, inner]) {
		const policy = /^<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(doc)?.[1] ?? '';
		for (const rule of ["default-src 'none'", "worker-src 'none'", "frame-src 'none'", "connect-src 'none'", "form-action 'none'"]) {
			assert.ok(policy.split('; ').includes(rule), rule);
		}
		assert.doesNotMatch(policy, /https?:|\*/);
	}
});

test('links, which could still connect to a server, are taken out', () => {
	const doc = sandboxedDocument('<LINK rel="preconnect"\n href="https://fonts.gstatic.com" crossorigin><p>text</p>');
	assert.doesNotMatch(doc, /gstatic/);
	assert.match(doc, /<p>text<\/p>/);
});
