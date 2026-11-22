import { EditorView } from '@codemirror/view';
import { App, Menu, setIcon, setTooltip, TFile } from 'obsidian';

/** Obsidian's bar of actions on a Live Preview block widget, holding its "Edit this block" button. */
function obsidianActionsBar(viewerEl: HTMLElement): HTMLElement | null {
	const widgetEl = viewerEl.closest<HTMLElement>('.cm-embed-block');
	return Array.from(widgetEl?.children ?? []).find((el): el is HTMLElement => el.hasClass('embed-actions')) ?? null;
}

/** A button in `barEl`, built like Obsidian's embed actions. */
function addAction(barEl: HTMLElement, icon: string, tooltip: string, onClick: (el: HTMLElement) => void): HTMLElement {
	const el = barEl.createDiv('embed-action');
	setIcon(el, icon);
	setTooltip(el, tooltip);
	el.addEventListener('click', (evt) => {
		evt.stopPropagation();
		onClick(el);
	});
	return el;
}

/** In Live Preview, select an embed's `![[…]]` text, as Obsidian's "Edit this block" does. */
function selectEmbedText(embedEl: HTMLElement): void {
	const view = EditorView.findFromDOM(embedEl);
	if (!view) return;
	const from = view.posAtDOM(embedEl);
	const line = view.state.doc.lineAt(from);
	const link = /^!\[\[[^\]]*\]\]/.exec(line.text.slice(from - line.from));
	view.dispatch({ selection: { anchor: from, head: from + (link?.[0].length ?? 0) } });
	view.focus();
}

/**
 * The viewer's actions, built like Obsidian's embed actions (checked
 * against Obsidian 1.15.1): More options (the menu Obsidian shows on an
 * embedded PDF) and Open in new tab. In a Live Preview code block they go
 * left of Obsidian's "Edit this block" button; elsewhere, where there's
 * none, in a bar of their own at the viewer's top right, which in Live
 * Preview also gets an "Edit this block" button for the embed's text.
 */
export class OpenInTabButton {
	readonly el: HTMLElement;
	private readonly addedEls: HTMLElement[];
	/** The bar made for the buttons where Obsidian has none; inside the viewer's element. */
	private readonly ownBarEl: HTMLElement | null;

	constructor(app: App, viewerEl: HTMLElement, file: TFile, sourcePath: string) {
		const obsidianBar = obsidianActionsBar(viewerEl);
		const barEl = obsidianBar ?? viewerEl.createDiv('embed-actions');
		this.ownBarEl = obsidianBar ? null : barEl;
		const moreEl = addAction(barEl, 'lucide-more-horizontal', 'More options', (el) => {
			const menu = new Menu().setParentElement(el);
			if (!app.workspace.handleLinkContextMenu(menu, file.path, sourcePath)) return;
			const rect = el.getBoundingClientRect();
			menu.showAtPosition({ x: rect.x, y: rect.bottom, width: rect.width, overlap: true, left: true });
		});
		const embedEl = viewerEl.closest<HTMLElement>('.internal-embed');
		const editEl =
			embedEl && viewerEl.closest('.cm-content') && !obsidianBar
				? addAction(barEl, 'lucide-code-2', 'Edit this block', () => selectEmbedText(embedEl))
				: null;
		this.el = addAction(barEl, 'lucide-maximize-2', 'Open in new tab', () => {
			void app.workspace.getLeaf('tab').openFile(file);
		});
		this.el.addClass('master-plugin-molecule-open');
		this.addedEls = [moreEl, ...(editEl ? [editEl] : []), this.el];
		barEl.prepend(...this.addedEls);
	}

	/** Put the own bar back once the viewer's element has been emptied for a redraw. */
	reattach(viewerEl: HTMLElement): void {
		if (this.ownBarEl) viewerEl.prepend(this.ownBarEl);
	}

	remove(): void {
		for (const el of this.addedEls) el.remove();
		this.ownBarEl?.remove();
	}
}
