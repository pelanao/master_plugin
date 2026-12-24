import { Text } from '@codemirror/state';
import { App, Editor, Notice } from 'obsidian';
import { inCodeBlock } from '../code-blocks/code-block-keys';

/** A whole page, not a piece of HTML in a note's text. */
const PAGE = /^\s*(?:<!doctype html|<html[\s>])/i;
/** Not allowed in file names, or in links to them. */
const NOT_IN_NAMES = /[\\/:*?"<>|#^[\]]+/g;

/** The file name for `html`: its title, or "Widget". */
export function fileName(html: string): string {
	const title = new DOMParser().parseFromString(html, 'text/html').title;
	const name = title.replace(NOT_IN_NAMES, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
	return `${name || 'Widget'}.html`;
}

/**
 * A pasted HTML page is saved as a file, where Obsidian puts attachments, and
 * embedded at the cursor. In a code block it's pasted as text.
 */
export function pastePage(app: App, evt: ClipboardEvent, editor: Editor, notePath: string): void {
	const html = evt.clipboardData?.getData('text/plain') ?? '';
	if (evt.defaultPrevented || !PAGE.test(html)) return;
	if (inCodeBlock(Text.of(editor.getValue().split('\n')), editor.getCursor().line + 1)) return;
	evt.preventDefault();
	void savePage(app, html, notePath).then(
		(embed) => editor.replaceSelection(embed),
		(error) => {
			new Notice(`Couldn't save the pasted HTML as a file, so it was pasted as text. ${String(error)}`);
			editor.replaceSelection(html);
		},
	);
}

async function savePage(app: App, html: string, notePath: string): Promise<string> {
	const path = await app.fileManager.getAvailablePathForAttachment(fileName(html), notePath);
	const file = await app.vault.create(path, html);
	return `!${app.fileManager.generateMarkdownLink(file, notePath)}`;
}
