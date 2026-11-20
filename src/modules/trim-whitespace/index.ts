import { App, Editor, MarkdownFileInfo, MarkdownView, Notice, SettingDefinitionItem } from 'obsidian';
import { FeatureModule } from '../feature-module';
import { AutoTrimmer, withoutEditsAtCursors } from './auto-trim';
import { hookSaveCommand } from './save-hook';
import {
	DEFAULT_TRIM_WHITESPACE_SETTINGS,
	trimWhitespaceSettingDefinitions,
	TrimWhitespaceSettings,
	upgradeTrimWhitespaceSettings,
} from './settings';
import { findTrimEdits, TrimOptions } from './trim';

/**
 * Trims whitespace from the open note when you save it by hand
 * (Cmd/Ctrl+S, or "Save current file"), and optionally a short while
 * after you stop typing. Obsidian's automatic saves aren't touched.
 * Based on the Trim Whitespace plugin by zlovatt.
 */
export class TrimWhitespaceModule extends FeatureModule<TrimWhitespaceSettings> {
	readonly id = 'trim-whitespace';
	readonly name = 'Trim whitespace';
	readonly icon = 'eraser';
	readonly description =
		'Remove extra spaces, tabs and blank lines from a note when you save it with Cmd/Ctrl+S, or while you type.';
	readonly defaultSettings = DEFAULT_TRIM_WHITESPACE_SETTINGS;
	/** Obsidian's "Save current file", which trims before saving. */
	readonly relatedCommandIds = ['editor:save-file'];

	private readonly autoTrimmer = new AutoTrimmer<Editor>(
		(editor) => trimEditor(editor, this.settings, editorTabSize(this.app), true),
		() => this.settings.autoTrimDelay * 1000,
	);

	onload(): void {
		const unhook = hookSaveCommand(this.app, () => this.trimActiveNote());
		if (unhook) {
			this.register(unhook);
		} else {
			new Notice("Trim whitespace: couldn't find Obsidian's save command.");
		}

		this.registerEvent(
			this.app.workspace.on('editor-change', (editor, info) =>
				this.onEditorChange(editor, info),
			),
		);
		this.register(() => this.autoTrimmer.cancel());
	}

	upgradeSettings(saved: Partial<TrimWhitespaceSettings>): Partial<TrimWhitespaceSettings> {
		return upgradeTrimWhitespaceSettings(saved);
	}

	settingDefinitions(): SettingDefinitionItem[] {
		return trimWhitespaceSettingDefinitions(this.settings, () => this.saveSettings());
	}

	private trimActiveNote(): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view) trimEditor(view.editor, this.settings, editorTabSize(this.app));
	}

	/** Schedule a trim of a note being edited in a tab, if trimming while typing is on. */
	private onEditorChange(editor: Editor, info: MarkdownView | MarkdownFileInfo): void {
		if (!this.settings.autoTrim || !(info instanceof MarkdownView)) return;
		const file = info.file;
		this.autoTrimmer.changed(
			editor,
			() =>
				this.settings.autoTrim &&
				info.file === file &&
				info.editor === editor &&
				this.app.workspace.getLeavesOfType('markdown').some((leaf) => leaf.view === info),
		);
	}
}

/** The tab width set in **Settings → Editor**; 4 if it can't be read. */
function editorTabSize(app: App): number {
	// getConfig isn't in Obsidian's public typings, so it's checked first.
	const vault = app.vault as App['vault'] & { getConfig?(key: string): unknown };
	const size = vault.getConfig?.('tabSize');
	return typeof size === 'number' && size > 0 ? size : 4;
}

/**
 * Trim `editor`'s text in one undoable step. With `keepAtCursors`, the
 * whitespace touching each cursor, and anything selected, is left alone
 * (for trimming while typing).
 */
export function trimEditor(
	editor: Editor,
	options: TrimOptions,
	tabSize = 4,
	keepAtCursors = false,
): void {
	const text = editor.getValue();
	let edits = findTrimEdits(text, options, tabSize);
	if (keepAtCursors && edits.length > 0) {
		const selections = editor.listSelections().map((range): [number, number] => {
			const anchor = editor.posToOffset(range.anchor);
			const head = editor.posToOffset(range.head);
			return [Math.min(anchor, head), Math.max(anchor, head)];
		});
		edits = withoutEditsAtCursors(text, edits, selections);
	}
	if (edits.length === 0) return;
	editor.transaction({
		changes: edits.map((edit) => ({
			from: editor.offsetToPos(edit.from),
			to: editor.offsetToPos(edit.to),
			text: edit.text,
		})),
	});
}
