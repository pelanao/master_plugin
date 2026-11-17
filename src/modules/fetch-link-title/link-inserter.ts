import { Editor, Notice } from 'obsidian';
import type { FetchLinkTitleSettings } from './settings';
import { fetchPageTitle } from './title-fetcher';
import {
	cleanTitle,
	escapeMarkdown,
	hostnameOf,
	isBlocked,
	normalizeUrl,
	shortenTitle,
} from './url';

const PLACEHOLDER = 'Fetching title';
const FALLBACK_TITLE = 'Title unavailable';

/** Turns web addresses in the editor into `[title](url)` links. */
export class LinkInserter {
	constructor(private readonly settings: () => FetchLinkTitleSettings) {}

	/**
	 * Insert `url` in place of the selection, as a link with the page's title.
	 * Inserts the plain address instead when it's already part of a link or
	 * an HTML attribute.
	 */
	async insertUrl(editor: Editor, url: string): Promise<void> {
		const settings = this.settings();

		if (isAfterLinkStart(editor) || isAfterQuote(editor)) {
			editor.replaceSelection(url);
			return;
		}

		const selected = editor.getSelection().trim();
		if (selected && settings.preserveSelectionAsTitle) {
			editor.replaceSelection(`[${selected}](${normalizeUrl(url)})`);
			return;
		}

		await this.replaceSelectionWithTitledLink(editor, url);
	}

	/**
	 * Replace the selection with a link to `url`, showing a placeholder
	 * title until the real one has been fetched.
	 */
	async replaceSelectionWithTitledLink(
		editor: Editor,
		url: string,
	): Promise<void> {
		const settings = this.settings();
		const link = normalizeUrl(url);

		if (isBlocked(url, settings.blocklist)) {
			editor.replaceSelection(`[${hostnameOf(url)}](${link})`);
			return;
		}

		if (!navigator.onLine) {
			new Notice('No internet connection. Inserted the link without a title.');
			editor.replaceSelection(`[${hostnameOf(url)}](${link})`);
			return;
		}

		// A unique placeholder, so it can be found again even if the
		// note changes while the page loads.
		const placeholder = `${PLACEHOLDER} #${randomId()}`;
		editor.replaceSelection(`[${placeholder}](${link})`);

		const fetched = cleanTitle(
			await fetchPageTitle(url, { useBrowser: settings.useBrowser }),
		);
		const title = shortenTitle(
			escapeMarkdown(fetched || FALLBACK_TITLE),
			settings.maxTitleLength,
		);

		const text = editor.getValue();
		const start = text.indexOf(placeholder);
		if (start < 0) return; // The user deleted the placeholder.
		editor.replaceRange(
			title,
			editor.offsetToPos(start),
			editor.offsetToPos(start + placeholder.length),
		);
	}
}

/** The cursor follows `](`, so the address is the target of a link being typed. */
function isAfterLinkStart(editor: Editor): boolean {
	return textBeforeCursor(editor, 2) === '](';
}

/** The cursor follows a quote, as in `<a href="`. */
function isAfterQuote(editor: Editor): boolean {
	const before = textBeforeCursor(editor, 1);
	return before === '"' || before === "'";
}

function textBeforeCursor(editor: Editor, length: number): string {
	const cursor = editor.getCursor('from');
	const ch = Math.max(0, cursor.ch - length);
	return editor.getRange({ line: cursor.line, ch }, cursor);
}

function randomId(): string {
	return Math.random().toString(36).slice(2, 6);
}
