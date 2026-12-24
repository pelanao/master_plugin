import { Component, Keymap, setIcon, setTooltip, TextFileView, TFile, ViewStateResult, WorkspaceLeaf } from 'obsidian';
import { addNoteFooter } from '../note-layout';
import { addToolbar, addToolbarButton } from '../toolbar';
import { addFrame, sandboxedDocument } from './sandbox';

export const HTML_EXTENSIONS = ['html', 'htm'];
export const HTML_ICON = 'app-window';
export const HTML_VIEW_TYPE = 'master-plugin-html';

/**
 * An HTML file in its own tab, framed like a structure's: its preview, or
 * its code to edit, which Obsidian saves as you type, with the backlinks
 * footer below. A toolbar button switches between them.
 */
export class HtmlFileView extends TextFileView {
	icon = HTML_ICON;
	private editing = false;
	private readonly frameEl = this.contentEl.createDiv('master-plugin-frame mod-pdf');
	private readonly toolbar = addToolbar(this.frameEl, false);
	private readonly restartButtonEl = addToolbarButton(this.toolbar.leftEl, 'lucide-rotate-ccw', 'Restart', () => this.draw());
	private readonly modeButtonEl = addToolbarButton(this.toolbar.barEl.createDiv('pdf-toolbar-right'), '', '', () => this.switchMode());
	private readonly codeEl = this.frameEl.createEl('textarea', { cls: 'master-plugin-html-code', attr: { spellcheck: 'false' } });
	/** The open file's footer, and its preview's frame unless editing. */
	private shown: Component | null = null;

	constructor(leaf: WorkspaceLeaf) {
		super(leaf);
		this.contentEl.addClass('master-plugin-html-view');
		this.registerDomEvent(this.codeEl, 'input', () => {
			this.data = this.codeEl.value;
			this.requestSave();
		});
		// The code scrolls by itself, so this is how to reach the footer from anywhere in it.
		this.registerDomEvent(this.codeEl, 'wheel', (evt) => {
			if (!Keymap.isModifier(evt, 'Mod')) return;
			evt.preventDefault();
			this.contentEl.scrollTop += evt.deltaY;
		});
	}

	getViewType(): string {
		return HTML_VIEW_TYPE;
	}

	canAcceptExtension(extension: string): boolean {
		return HTML_EXTENSIONS.includes(extension);
	}

	/** `mode` as in notes' tabs. */
	getState(): Record<string, unknown> {
		return { ...super.getState(), mode: this.editing ? 'source' : 'preview' };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const editing = (state as { mode?: unknown } | null)?.mode === 'source';
		const switched = editing !== this.editing;
		this.editing = editing;
		await super.setState(state, result); // Draws if it opens another file.
		if (switched) this.draw();
	}

	async onRename(file: TFile): Promise<void> {
		await super.onRename(file);
		this.toolbar.titleEl.setText(file.name);
	}

	/** Not the box's text: that has its line ends changed, so just opening a file would save it. */
	getViewData(): string {
		return this.data;
	}

	setViewData(data: string): void {
		this.data = data;
		this.codeEl.value = data;
		this.draw();
	}

	clear(): void {
		this.data = '';
		this.codeEl.value = '';
		this.closeFile();
	}

	private switchMode(): void {
		this.editing = !this.editing;
		this.draw();
		if (this.editing) this.codeEl.focus();
		void this.app.workspace.requestSaveLayout();
	}

	private draw(): void {
		this.closeFile();
		this.codeEl.toggle(this.editing);
		this.restartButtonEl.toggleVisibility(!this.editing);
		setIcon(this.modeButtonEl, this.editing ? 'lucide-book-open' : 'lucide-edit-3');
		setTooltip(this.modeButtonEl, this.editing ? 'Show preview' : 'Edit code');
		if (!this.file) return;
		this.toolbar.titleEl.setText(this.file.name);
		const shown = this.addChild(new Component());
		this.shown = shown;
		addNoteFooter(this.app, shown, this.contentEl, this.file);
		if (this.editing) return;
		addFrame(this.frameEl, shown).setAttribute('srcdoc', sandboxedDocument(this.data));
	}

	private closeFile(): void {
		if (this.shown) this.removeChild(this.shown);
		this.shown = null;
	}
}
