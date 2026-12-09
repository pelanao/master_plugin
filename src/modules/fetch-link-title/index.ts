import { Command, Editor, Notice, SettingDefinitionItem } from 'obsidian';
import { FeatureModule } from '../feature-module';
import { closeBrowser } from './browser-title';
import { LinkInserter } from './link-inserter';
import {
	DEFAULT_FETCH_LINK_TITLE_SETTINGS,
	FetchLinkTitleSettings,
	fetchLinkTitleSettingDefinitions,
	upgradeFetchLinkTitleSettings,
} from './settings';
import { findLinkAt, isImageUrl, isUrl } from './url';

/**
 * Turns pasted or dropped web addresses into `[page title](url)` links.
 *
 * Network use: fetches each linked page from its own site to read the
 * title. Nothing else is sent anywhere. Off until enabled in settings.
 */
export class FetchLinkTitleModule extends FeatureModule<FetchLinkTitleSettings> {
	readonly id = 'fetch-link-title';
	readonly name = 'Fetch link title';
	readonly icon = 'search';
	readonly description =
		'Turn pasted web addresses into links titled with the page name. Downloads each linked page to read its title.';
	readonly defaultSettings = DEFAULT_FETCH_LINK_TITLE_SETTINGS;

	private readonly inserter = new LinkInserter(() => this.settings);

	onload(): void {
		this.register(closeBrowser);
		this.registerEvent(
			this.app.workspace.on('editor-paste', (evt, editor) =>
				this.onPaste(evt, editor),
			),
		);
		this.registerEvent(
			this.app.workspace.on('editor-drop', (evt, editor) =>
				this.onDrop(evt, editor),
			),
		);
	}

	protected defineCommands(): Command[] {
		return [
			{
				id: 'paste',
				name: 'Paste web address with title',
				editorCallback: (editor) => void this.pasteWithTitle(editor),
			},
			// Default hotkeys match the obsidian-auto-link-title plugin. As a
			// hotkey, Cmd/Ctrl+Shift+V runs before Obsidian's own "Paste as
			// plain text", so no paste event fires and no title is fetched.
			{
				id: 'plain-paste',
				name: 'Paste without fetching title',
				hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'v' }],
				editorCallback: (editor) => void this.plainPaste(editor),
			},
			{
				id: 'add-title',
				name: 'Add title to existing link',
				hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'e' }],
				editorCallback: (editor) => void this.addTitleAtCursor(editor),
			},
		];
	}

	upgradeSettings(saved: Partial<FetchLinkTitleSettings>): Partial<FetchLinkTitleSettings> {
		return upgradeFetchLinkTitleSettings(saved);
	}

	settingDefinitions(): SettingDefinitionItem[] {
		return fetchLinkTitleSettingDefinitions(this.settings, () => this.saveSettings());
	}

	private onPaste(evt: ClipboardEvent, editor: Editor): void {
		if (!this.settings.enhancePaste || evt.defaultPrevented) return;
		const text = evt.clipboardData?.getData('text/plain') ?? '';
		if (!this.shouldHandle(text)) return;

		evt.preventDefault();
		void this.inserter.insertUrl(editor, text.trim());
	}

	private onDrop(evt: DragEvent, editor: Editor): void {
		if (!this.settings.enhanceDrop || evt.defaultPrevented) return;
		const text = evt.dataTransfer?.getData('text/plain') ?? '';
		if (!this.shouldHandle(text)) return;

		evt.preventDefault();
		void this.inserter.insertUrl(editor, text.trim());
	}

	/** Only plain web addresses; images are left to Obsidian's own handling. */
	private shouldHandle(text: string): boolean {
		return isUrl(text) && !isImageUrl(text);
	}

	private async pasteWithTitle(editor: Editor): Promise<void> {
		const text = await readClipboard();
		if (!text) return;
		if (!this.shouldHandle(text)) {
			editor.replaceSelection(text);
			return;
		}
		await this.inserter.insertUrl(editor, text.trim());
	}

	private async plainPaste(editor: Editor): Promise<void> {
		const text = await readClipboard();
		if (text) editor.replaceSelection(text);
	}

	/** Replace the link or address under the cursor with a freshly titled link. */
	private async addTitleAtCursor(editor: Editor): Promise<void> {
		const cursor = editor.getCursor();
		const link = findLinkAt(editor.getLine(cursor.line), cursor.ch);
		if (!link) {
			new Notice('No web address found at this position.');
			return;
		}
		editor.setSelection(
			{ line: cursor.line, ch: link.from },
			{ line: cursor.line, ch: link.to },
		);
		await this.inserter.replaceSelectionWithTitledLink(editor, link.url);
	}
}

async function readClipboard(): Promise<string> {
	try {
		return await navigator.clipboard.readText();
	} catch {
		new Notice("Couldn't read the clipboard.");
		return '';
	}
}
