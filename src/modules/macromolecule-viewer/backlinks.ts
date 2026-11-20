import { App, getLinkpath, Keymap, ReferenceCache, setIcon, TFile } from 'obsidian';

/** Characters of context kept on each side of a link in a snippet. */
const CONTEXT = 100;

/** A note linking to the file, with each link to it. */
export interface Backlink {
	source: TFile;
	refs: ReferenceCache[];
}

/** Notes with links or embeds resolving to `file`, by name, from Obsidian's link index. */
export function findBacklinks(app: App, file: TFile): Backlink[] {
	const { metadataCache, vault } = app;
	const backlinks: Backlink[] = [];
	for (const [path, targets] of Object.entries(metadataCache.resolvedLinks)) {
		if (!targets[file.path]) continue;
		const source = vault.getFileByPath(path);
		if (!source) continue;
		const cache = metadataCache.getFileCache(source);
		const refs = [...(cache?.links ?? []), ...(cache?.embeds ?? [])]
			.filter((ref) => metadataCache.getFirstLinkpathDest(getLinkpath(ref.link), path) === file)
			.sort((a, b) => a.position.start.offset - b.position.start.offset);
		if (refs.length > 0) backlinks.push({ source, refs });
	}
	return backlinks.sort((a, b) => a.source.basename.localeCompare(b.source.basename));
}

/** The line around `ref` in `text`, cut to `CONTEXT` characters each side, split at the link. */
export function snippet(text: string, ref: ReferenceCache): [string, string, string] {
	const { start, end } = ref.position;
	const lineStart = text.lastIndexOf('\n', start.offset - 1) + 1;
	const lineEnd = text.indexOf('\n', end.offset);
	const before = text.slice(Math.max(lineStart, start.offset - CONTEXT), start.offset);
	const after = text.slice(end.offset, Math.min(lineEnd < 0 ? text.length : lineEnd, end.offset + CONTEXT));
	return [before.trimStart(), text.slice(start.offset, end.offset), after.trimEnd()];
}

/**
 * "Linked mentions" below a structure, built like Obsidian's backlinks at
 * the bottom of a note (checked against Obsidian 1.15.1) and with its CSS
 * classes, so it looks the same.
 */
export class BacklinksSection {
	private readonly headerEl: HTMLElement;
	private readonly countEl: HTMLElement;
	private readonly listEl: HTMLElement;
	/** Bumped on each show, so an older one that finishes late is dropped. */
	private shows = 0;

	constructor(
		parentEl: HTMLElement,
		private readonly app: App,
	) {
		const pane = parentEl.createDiv('embedded-backlinks').createDiv('backlink-pane');
		this.headerEl = pane.createDiv('tree-item-self is-clickable');
		setIcon(this.headerEl.createSpan('tree-item-icon collapse-icon'), 'right-triangle');
		this.headerEl.createDiv({ cls: 'tree-item-inner', text: 'Linked mentions' });
		this.countEl = this.headerEl.createDiv('tree-item-flair-outer').createSpan('tree-item-flair');
		this.listEl = pane.createDiv('search-result-container');
		this.headerEl.addEventListener('click', () => this.setCollapsed(!this.headerEl.hasClass('is-collapsed')));
	}

	async show(file: TFile | null): Promise<void> {
		const show = ++this.shows;
		const backlinks = file ? findBacklinks(this.app, file) : [];
		const texts = await Promise.all(backlinks.map(({ source }) => this.app.vault.cachedRead(source)));
		if (show !== this.shows) return;

		this.listEl.empty();
		// Like Obsidian's: the number of links, not of notes.
		this.countEl.setText(String(backlinks.reduce((n, { refs }) => n + refs.length, 0)));
		if (backlinks.length === 0) {
			this.listEl.createDiv({ cls: 'search-empty-state', text: 'No backlinks found.' });
		}
		backlinks.forEach(({ source, refs }, i) => this.addResult(source, refs, texts[i] ?? ''));
	}

	private addResult(source: TFile, refs: ReferenceCache[], text: string): void {
		const resultEl = this.listEl.createDiv('tree-item search-result');
		const titleEl = resultEl.createDiv('tree-item-self search-result-file-title is-clickable');
		titleEl.createDiv({ cls: 'tree-item-inner', text: source.basename });
		titleEl.createDiv('tree-item-flair-outer').createSpan({ cls: 'tree-item-flair', text: String(refs.length) });
		titleEl.addEventListener('click', (evt) => this.open(source, evt));

		const matchesEl = resultEl.createDiv('search-result-file-matches');
		for (const ref of refs) {
			const [before, link, after] = snippet(text, ref);
			const matchEl = matchesEl.createDiv('search-result-file-match tappable');
			matchEl.appendText(before);
			matchEl.createSpan({ cls: 'search-result-file-matched-text', text: link });
			matchEl.appendText(after);
			matchEl.addEventListener('click', (evt) => this.open(source, evt, ref.position.start.line));
		}
	}

	/** Like Obsidian: Cmd/Ctrl-click opens in a new tab. */
	private open(source: TFile, evt: MouseEvent, line?: number): void {
		void this.app.workspace
			.getLeaf(Keymap.isModEvent(evt))
			.openFile(source, line === undefined ? {} : { eState: { line } });
	}

	private setCollapsed(collapsed: boolean): void {
		this.headerEl.toggleClass('is-collapsed', collapsed);
		this.headerEl.find('.collapse-icon')?.toggleClass('is-collapsed', collapsed);
		this.listEl.toggle(!collapsed);
	}
}
