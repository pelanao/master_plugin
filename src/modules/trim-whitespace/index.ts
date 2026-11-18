import { App, Editor, MarkdownView, Notice } from 'obsidian';
import { FeatureModule } from '../feature-module';
import { hookSaveCommand } from './save-hook';
import {
	DEFAULT_TRIM_WHITESPACE_SETTINGS,
	renderTrimWhitespaceSettings,
	TrimWhitespaceSettings,
} from './settings';
import { findTrimEdits, TrimOptions } from './trim';

/**
 * Trims whitespace from the open note when you save it by hand
 * (Cmd/Ctrl+S, or "Save current file"). Obsidian's automatic saves
 * aren't touched. Based on the trim-on-save part of the Trim Whitespace
 * plugin by zlovatt.
 */
export class TrimWhitespaceModule extends FeatureModule<TrimWhitespaceSettings> {
	readonly id = 'trim-whitespace';
	readonly name = 'Trim whitespace on save';
	readonly icon = 'eraser';
	readonly description =
		'Remove extra spaces, tabs and blank lines from a note when you save it with Cmd/Ctrl+S.';
	readonly defaultSettings = DEFAULT_TRIM_WHITESPACE_SETTINGS;
	/** Obsidian's "Save current file", which trims before saving. */
	readonly relatedCommandIds = ['editor:save-file'];

	onload(): void {
		const unhook = hookSaveCommand(this.app, () => this.trimActiveNote());
		if (unhook) {
			this.register(unhook);
		} else {
			new Notice("Trim whitespace on save: couldn't find Obsidian's save command.");
		}
	}

	displaySettings(containerEl: HTMLElement): void {
		renderTrimWhitespaceSettings(containerEl, this.settings, () =>
			this.saveSettings(),
		);
	}

	private trimActiveNote(): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view) trimEditor(view.editor, this.settings, editorTabSize(this.app));
	}
}

/** The tab width set in **Settings → Editor**; 4 if it can't be read. */
function editorTabSize(app: App): number {
	// getConfig isn't in Obsidian's public typings, so it's checked first.
	const vault = app.vault as App['vault'] & { getConfig?(key: string): unknown };
	const size = vault.getConfig?.('tabSize');
	return typeof size === 'number' && size > 0 ? size : 4;
}

/** Trim `editor`'s text in one undoable step. */
export function trimEditor(editor: Editor, options: TrimOptions, tabSize = 4): void {
	const edits = findTrimEdits(editor.getValue(), options, tabSize);
	if (edits.length === 0) return;
	editor.transaction({
		changes: edits.map((edit) => ({
			from: editor.offsetToPos(edit.from),
			to: editor.offsetToPos(edit.to),
			text: edit.text,
		})),
	});
}
