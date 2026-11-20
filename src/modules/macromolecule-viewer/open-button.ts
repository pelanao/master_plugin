import { App, setIcon, setTooltip, TFile } from 'obsidian';

/** Obsidian's bar of actions on a Live Preview block widget, holding its "Edit this block" button. */
function obsidianActionsBar(viewerEl: HTMLElement): HTMLElement | null {
	const widgetEl = viewerEl.closest<HTMLElement>('.cm-embed-block');
	return Array.from(widgetEl?.children ?? []).find((el): el is HTMLElement => el.hasClass('embed-actions')) ?? null;
}

/**
 * A button opening the structure file in a new tab, built like Obsidian's
 * embed actions (checked against Obsidian 1.15.1). In a Live Preview code
 * block it goes left of Obsidian's "Edit this block" button; elsewhere,
 * where there's none, in a bar of its own at the viewer's top right.
 */
export class OpenInTabButton {
	readonly el: HTMLElement;
	/** The bar made for the button where Obsidian has none; inside the viewer's element. */
	private readonly ownBarEl: HTMLElement | null;

	constructor(app: App, viewerEl: HTMLElement, file: TFile) {
		const obsidianBar = obsidianActionsBar(viewerEl);
		const barEl = obsidianBar ?? viewerEl.createDiv('embed-actions');
		this.ownBarEl = obsidianBar ? null : barEl;
		this.el = barEl.createDiv('embed-action master-plugin-molecule-open');
		barEl.prepend(this.el);
		setIcon(this.el, 'lucide-maximize-2');
		setTooltip(this.el, 'Open in new tab');
		this.el.addEventListener('click', (evt) => {
			evt.stopPropagation();
			void app.workspace.getLeaf('tab').openFile(file);
		});
	}

	/** Put the own bar back once the viewer's element has been emptied for a redraw. */
	reattach(viewerEl: HTMLElement): void {
		if (this.ownBarEl) viewerEl.prepend(this.ownBarEl);
	}

	remove(): void {
		this.el.remove();
		this.ownBarEl?.remove();
	}
}
