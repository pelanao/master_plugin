import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeElement, MarkdownPreviewRenderer } from 'obsidian';
import { SANDBOX, sandboxedDocument } from '../src/modules/html-widgets/sandbox';
import { fakeApp, fakePlugin } from './support/fakes';

const ID = 'html-widgets';
const blocks = MarkdownPreviewRenderer.codeBlockPostProcessors as Record<string, (html: string, el: unknown, ctx: unknown) => void>;

function plugin(modules: Record<string, unknown>) {
	const fake = fakeApp();
	let redraws = 0;
	(fake.app.workspace as Record<string, unknown>).trigger = () => redraws++;
	const p = fakePlugin({ enabled: true, modules: modules as never }, fake);
	return { p, mod: p.modules.all.find((m: { id: string }) => m.id === ID), redraws: () => redraws };
}

/** A note's code block, as Obsidian hands it over, and what it loads. */
function draw(html: string) {
	const el = new FakeElement();
	const children: { load(): void; unload(): void }[] = [];
	blocks['html-widget']!(html, el, { addChild: (child: { load(): void; unload(): void }) => (children.push(child), child.load()) });
	return { el, child: children[0]! };
}

/** Undo one level of attribute escaping. */
const unescape = (text: string) => text.replace(/&quot;/g, '"').replace(/&amp;/g, '&');

test('off by default', () => {
	const { p, mod } = plugin({});
	assert.equal(p.modules.isRunning(mod), false);
	assert.equal(blocks['html-widget'], undefined);
});

test('a widget runs in a sandboxed frame; switching the module off removes it and the code block', async () => {
	const processors = MarkdownPreviewRenderer.postProcessors.size;
	const { p, mod, redraws } = plugin({ [ID]: { enabled: true, settings: { height: 300 } } });
	const { el, child } = draw('<b>hi</b>');
	const [frame] = el.children;
	assert.equal(frame?.attrs.sandbox, 'allow-scripts allow-forms', 'never allow-same-origin');
	assert.ok(frame?.attrs.srcdoc?.includes('hi'));
	assert.equal(frame?.style['--master-plugin-widget-height'], '300px');

	child.unload();
	assert.equal(el.children.length, 0, 'gone with its note');

	const second = draw('x');
	const before = redraws();
	await p.modules.setEnabled(mod, false);
	assert.equal(second.el.children.length, 0);
	assert.equal(blocks['html-widget'], undefined);
	assert.equal(MarkdownPreviewRenderer.postProcessors.size, processors);
	assert.equal(redraws(), before + 1);
	await p.modules.setEnabled(mod, true);
	assert.ok(blocks['html-widget'], 'on again without a duplicate');
	await p.modules.setEnabled(mod, false);
});

test('the policy comes before the widget, in both frames, and its HTML cannot end the inner frame', () => {
	const html = '<a title="x">"></iframe>&quot;</a>';
	const outer = sandboxedDocument(html);
	const [, start, srcdoc, end] = /^(.*)<iframe sandbox="[^"]*" srcdoc="([^"]*)">(<\/iframe>)$/.exec(outer) ?? [];
	assert.ok(srcdoc && end, 'one attribute holds the whole widget');
	const inner = unescape(srcdoc);
	assert.ok(inner.endsWith(html), 'unchanged');
	assert.ok(outer.includes(`<iframe sandbox="${SANDBOX}"`));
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
