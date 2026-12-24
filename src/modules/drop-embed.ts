import { EditorState, Extension, Transaction, TransactionSpec } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { Platform } from 'obsidian';

const WIKILINK = /\[\[([^\]|#]+)[^\]]*\]\]/g;
const MARKDOWN_LINK = /\[[^\]]*\]\(<?([^)>]+)>?\)/g;

function hasExtension(path: string, extensions: string[]): boolean {
	return extensions.includes(path.split('.').pop()?.toLowerCase() ?? '');
}

/** Where in `text` a `!` turns a link to a file with one of `extensions` into an embed. */
export function linksToEmbed(text: string, extensions: string[]): number[] {
	const starts: number[] = [];
	for (const pattern of [WIKILINK, MARKDOWN_LINK]) {
		for (const match of text.matchAll(pattern)) {
			if (hasExtension(match[1] ?? '', extensions) && text[match.index - 1] !== '!') starts.push(match.index);
		}
	}
	return starts.sort((a, b) => a - b);
}

/**
 * Dropping a file with one of `extensions` into a note inserts an embed, as Obsidian does
 * for images and PDFs. Obsidian embeds only its own fixed list of file
 * types (checked against 1.15.1), so during a drop the links it inserts to
 * such files get the `!`. The modifier that drops plain links
 * (Shift on macOS, Alt elsewhere) is left alone.
 */
export function embedDropped(extensions: string[]): Extension {
	let dropping = false;
	const watchDrops = ViewPlugin.define((view: EditorView) => {
		const onDrop = (evt: DragEvent) => {
			if (Platform.isMacOS ? evt.shiftKey : evt.altKey) return;
			dropping = true;
			// Obsidian inserts the links within the drop event, so this ends after it.
			window.setTimeout(() => (dropping = false));
		};
		view.dom.addEventListener('drop', onDrop, { capture: true });
		return { destroy: () => view.dom.removeEventListener('drop', onDrop, { capture: true }) };
	});
	const addBang = EditorState.transactionFilter.of((tr) => (dropping ? withEmbeds(tr, extensions) : tr));
	return [watchDrops, addBang];
}

/** `tr`, followed by the `!` that make the links it inserts to files with one of `extensions` embeds. */
export function withEmbeds(tr: Transaction, extensions: string[]): Transaction | readonly [Transaction, TransactionSpec] {
	const bangs: number[] = [];
	tr.changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
		const before = fromB > 0 ? tr.newDoc.sliceString(fromB - 1, fromB) : '';
		for (const start of linksToEmbed(before + inserted.toString(), extensions)) bangs.push(fromB - before.length + start);
	});
	if (bangs.length === 0) return tr;
	return [tr, { changes: bangs.map((from) => ({ from, insert: '!' })), sequential: true }];
}
