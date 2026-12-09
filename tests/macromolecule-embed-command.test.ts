import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TFile } from 'obsidian';
import { embedQuery, StructureEmbedSuggest, structureSuggestions } from '../src/modules/macromolecule-viewer/embed-command';
import { fakeApp, fakePlugin } from './support/fakes';

type Pos = { line: number; ch: number };

/** A one-line editor: enough for what the command and the suggest use. */
function fakeEditor(text: string, from: number, to = from) {
	const editor = {
		text,
		cursor: { line: 0, ch: from } as Pos,
		anchor: from,
		origin: '',
		getCursor: (which: string) => ({ line: 0, ch: which === 'to' ? to : editor.cursor.ch }),
		getSelection: () => editor.text.slice(from, to),
		getLine: () => editor.text,
		transaction(tx: { changes: { from: Pos; to: Pos; text: string }[]; selection: { from: Pos } }, origin: string) {
			const [change] = tx.changes;
			if (change) editor.text = editor.text.slice(0, change.from.ch) + change.text + editor.text.slice(change.to.ch);
			editor.cursor = tx.selection.from;
			editor.origin = origin;
		},
		replaceRange(text: string, a: Pos, b: Pos) {
			editor.text = editor.text.slice(0, a.ch) + text + editor.text.slice(b.ch);
		},
		setCursor(pos: Pos) {
			editor.cursor = pos;
		},
	};
	return editor;
}

const files = ['notes/lutein.md', 'Attachments/Lutein.sdf', 'x/1crn.PDB', 'a.pdf'].map((path) => new TFile(path));
const app = {
	vault: { getFiles: () => files },
	fileManager: { generateMarkdownLink: (file: TFile, source: string) => `[[${file.name}|from ${source}]]` },
};

describe('Embed structure', () => {
	test('Opt+L by default; its list goes ahead of Obsidian\'s link suggestions while the module runs', async () => {
		const fake = fakeApp();
		const p = fakePlugin({ enabled: true, modules: { 'macromolecule-viewer': { enabled: true, settings: {} } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === 'macromolecule-viewer');
		assert.deepEqual(mod.defineCommands()[0].hotkeys, [{ modifiers: ['Alt'], key: 'L' }]);
		const suggests = (fake.app.workspace as { editorSuggest: { suggests: unknown[] } }).editorSuggest;
		assert.ok(suggests.suggests[0] instanceof StructureEmbedSuggest);
		await p.modules.setEnabled(mod, false);
		assert.equal(suggests.suggests.length, 0);
		await p.modules.setEnabled(mod, true);
		assert.equal(suggests.suggests.length, 1, 'once, after turning it back on');
	});

	test('types ![[ as Insert embed does, lists only structure files, and embeds the one chosen', () => {
		const suggest = new StructureEmbedSuggest(app as never);
		const editor = fakeEditor('see  here', 4);
		suggest.begin(editor as never);
		assert.equal(editor.text, 'see ![[ here', 'no ]] yet: ![[lutein]] would embed the note while typing');
		assert.equal(editor.origin, 'input.autocomplete', 'the origin that opens suggestions');
		const context = suggest.onTrigger(editor.cursor, editor as never, null);
		assert.deepEqual(context, { start: { line: 0, ch: 7 }, end: { line: 0, ch: 7 }, query: '' });
		const found = suggest.getSuggestions({ ...context, query: '' } as never).map((s) => s.file.path);
		assert.deepEqual(found, ['Attachments/Lutein.sdf', 'x/1crn.PDB']);
		suggest.context = { ...context, editor, file: { path: 'n.md' } } as never;
		suggest.selectSuggestion({ file: files[1] as TFile, matches: null });
		assert.equal(editor.text, 'see ![[Lutein.sdf|from n.md]] here');
		assert.equal(editor.cursor.ch, 'see ![[Lutein.sdf|from n.md]]'.length);
		const closed = fakeEditor('![[]]', 3);
		suggest.begin(fakeEditor('', 0) as never);
		suggest.context = { start: { line: 0, ch: 3 }, end: { line: 0, ch: 3 }, query: '', editor: closed, file: { path: 'n.md' } } as never;
		suggest.selectSuggestion({ file: files[1] as TFile, matches: null });
		assert.equal(closed.text, '![[Lutein.sdf|from n.md]]', 'a ]] typed meanwhile is replaced too');
		assert.equal(suggest.onTrigger(editor.cursor, editor as never, null), null, 'done: a later [[ is Obsidian\'s');
	});

	test('the selection becomes the query', () => {
		const suggest = new StructureEmbedSuggest(app as never);
		const editor = fakeEditor('lut', 0, 3);
		suggest.begin(editor as never);
		assert.equal(editor.text, '![[lut');
		assert.equal(suggest.onTrigger(editor.cursor, editor as never, null)?.query, 'lut');
	});

	test('the query ends when the cursor leaves the brackets', () => {
		const start = { line: 0, ch: 3 };
		assert.equal(embedQuery('![[lu]]', start, { line: 0, ch: 5 }), 'lu');
		assert.equal(embedQuery('![[lu]]', start, { line: 0, ch: 7 }), null);
		assert.equal(embedQuery('![[lu]]', start, { line: 0, ch: 2 }), null);
		assert.equal(embedQuery('![[lu]]', start, { line: 1, ch: 5 }), null);
		assert.equal(embedQuery('x[[lu]]', start, { line: 0, ch: 5 }), null, 'the ![[ was deleted');
	});

	test('a query keeps the files whose path matches it', () => {
		assert.deepEqual(structureSuggestions(files.slice(1, 3), 'crn').map((s) => s.file.path), ['x/1crn.PDB']);
	});
});
