import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { EditorSelection, EditorState } from '@codemirror/state';
import { linksToEmbed, withEmbeds } from '../src/modules/drop-embed';

const EXTENSIONS = ['pdb', 'ent', 'cif', 'mmcif', 'bcif', 'sdf'];

describe('dropping a structure file embeds it', () => {
	test('wikilinks and markdown links to structure files get the !', () => {
		assert.deepEqual(linksToEmbed('[[1 sh2.pdb]] [[50% done.pdb]] [[1qo1.bcif]] [[aspirin.sdf]]', EXTENSIONS), [0, 14, 31, 45]);
		assert.deepEqual(linksToEmbed('[[a.CIF|alias]] [b](notes/b%20c.mmcif) [c](<d e.ent>)', EXTENSIONS), [0, 16, 39]);
	});

	test('other links and embeds already marked are left alone', () => {
		assert.deepEqual(linksToEmbed('[[note]] [[x.pdf]] ![[y.pdb]] [z](z.md)', EXTENSIONS), []);
	});

	test('in the editor, the dropped links become embeds and the cursor stays after them', () => {
		const state = EditorState.create({
			doc: 'see \n!',
			selection: EditorSelection.cursor(4),
			extensions: EditorState.transactionFilter.of((tr) => withEmbeds(tr, EXTENSIONS)),
		});
		const after = state.update(state.replaceSelection('[[a.pdb]]\n[[b.md]]\n[[c.cif]]')).state;
		assert.equal(after.doc.toString(), 'see ![[a.pdb]]\n[[b.md]]\n![[c.cif]]\n!');
		assert.equal(after.selection.main.head, 'see ![[a.pdb]]\n[[b.md]]\n![[c.cif]]'.length);
	});
});
