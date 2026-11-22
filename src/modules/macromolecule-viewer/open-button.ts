import { EditorView } from '@codemirror/view';
import { App, Menu, setIcon, setTooltip, TFile } from 'obsidian';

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
 * The viewer's actions, in a bar at its top right built like Obsidian's
 * embed actions (checked against Obsidian 1.15.1): More options (the menu
 * Obsidian shows on an embedded PDF), in Live Preview Edit this block (it
 * selects the embed's text), and Open in new tab.
 */
export class OpenInTabButton {
	readonly el: HTMLElement;
	private readonly barEl: HTMLElement;

	constructor(app: App, viewerEl: HTMLElement, file: TFile, sourcePath: string) {
		this.barEl = viewerEl.createDiv('embed-actions');
		addAction(this.barEl, 'lucide-more-horizontal', 'More options', (el) => {
			const menu = new Menu().setParentElement(el);
			if (!app.workspace.handleLinkContextMenu(menu, file.path, sourcePath)) return;
			const rect = el.getBoundingClientRect();
			menu.showAtPosition({ x: rect.x, y: rect.bottom, width: rect.width, overlap: true, left: true });
		});
		const embedEl = viewerEl.closest<HTMLElement>('.internal-embed');
		if (embedEl && viewerEl.closest('.cm-content')) {
			addAction(this.barEl, 'lucide-code-2', 'Edit this block', () => selectEmbedText(embedEl));
		}
		this.el = addAction(this.barEl, 'lucide-maximize-2', 'Open in new tab', () => {
			void app.workspace.getLeaf('tab').openFile(file);
		});
		this.el.addClass('master-plugin-molecule-open');
	}

	/** Put the bar back once the viewer's element has been emptied for a redraw. */
	reattach(viewerEl: HTMLElement): void {
		viewerEl.prepend(this.barEl);
	}

	remove(): void {
		this.barEl.remove();
	}
}
