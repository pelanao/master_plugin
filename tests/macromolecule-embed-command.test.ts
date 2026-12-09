import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TFile } from 'obsidian';
import { keepStructureFiles, StructureEmbeds } from '../src/modules/macromolecule-viewer/embed-command';
import { fakeApp, fakePlugin } from './support/fakes';

type Pos = { line: number; ch: number };

/** A one-line editor: enough for what the command uses. */
function fakeEditor(text: string, from: number, to = from) {
	const editor = {
		text,
		cursor: { line: 0, ch: from } as Pos,
		origin: '',
		getCursor: (which: string) => ({ line: 0, ch: which === 'to' ? to : from }),
		getSelection: () => text.slice(from, to),
		transaction(tx: { changes: { from: Pos; to: Pos; text: string }[]; selection: { from: Pos } }, origin: string) {
			const [change] = tx.changes;
			if (change) editor.text = editor.text.slice(0, change.from.ch) + change.text + editor.text.slice(change.to.ch);
			editor.cursor = tx.selection.from;
			editor.origin = origin;
		},
	};
	return editor;
}

const [note, sdf, pdb] = ['notes/lutein.md', 'Attachments/Lutein.sdf', 'x/1crn.PDB'].map((path) => new TFile(path));
const rows = [{ type: 'file', file: note }, { type: 'file', file: sdf }, { type: 'linktext' }, { type: 'alias', file: pdb }];

/** Obsidian's link suggestions, answering every query with `rows`. */
function fakeLinkSuggest() {
	return {
		suggestManager: { mode: 'file' },
		async getSuggestions() {
			return rows;
		},
	};
}

describe('Embed structure', () => {
	test('Opt+L by default', () => {
		const p = fakePlugin({ enabled: true, modules: { 'macromolecule-viewer': { enabled: true, settings: {} } } }, fakeApp());
		const mod = p.modules.all.find((m: { id: string }) => m.id === 'macromolecule-viewer');
		assert.deepEqual(mod.defineCommands()[0].hotkeys, [{ modifiers: ['Alt'], key: 'L' }]);
	});

	test('types ![[ before the selection, with no ]] yet: ![[lutein]] would embed the note while typing', () => {
		const embeds = new StructureEmbeds({ workspace: {} } as never);
		const editor = fakeEditor('see lut here', 4, 7);
		embeds.begin(editor as never);
		assert.equal(editor.text, 'see ![[lut here');
		assert.deepEqual(editor.cursor, { line: 0, ch: 10 });
		assert.equal(editor.origin, 'input.autocomplete', 'the origin that opens link suggestions');
	});

	test("Obsidian's link suggestions list only structure files for the link it typed, until unloaded", async () => {
		const suggest = fakeLinkSuggest();
		const embeds = new StructureEmbeds({ workspace: { editorSuggest: { suggests: [{}, suggest] } } } as never);
		const editor = fakeEditor('', 0);
		const ours = { editor, start: { line: 0, ch: 3 }, query: '' } as never;
		assert.deepEqual(await suggest.getSuggestions(ours), rows, 'before the command: all files');
		embeds.begin(editor as never);
		assert.deepEqual(await suggest.getSuggestions(ours), [rows[1], rows[3]]);
		suggest.suggestManager.mode = 'heading';
		assert.deepEqual(await suggest.getSuggestions(ours), rows, 'headings, blocks and display text as Obsidian lists them');
		suggest.suggestManager.mode = 'file';
		assert.deepEqual(await suggest.getSuggestions({ editor, start: { line: 2, ch: 2 } } as never), rows, 'another link');
		assert.deepEqual(await suggest.getSuggestions(ours), rows, 'done with the typed link once another is suggested for');
		embeds.begin(editor as never);
		embeds.unload();
		assert.equal(Object.hasOwn(suggest, 'getSuggestions'), true, 'its own method put back');
		assert.deepEqual(await suggest.getSuggestions(ours), rows);
	});

	test('with no structure file left, the "no match" row', () => {
		assert.deepEqual(keepStructureFiles([{ type: 'file', file: note }]), [{ type: 'none' }]);
	});
});
