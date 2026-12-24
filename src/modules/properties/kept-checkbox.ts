import { App, Component, MarkdownView, setTooltip, TFile } from 'obsidian';
import { CREATED, matchesFile, MODIFIED } from './dater';
import { forgetFlag, onKeptChange, rememberFlag, wasFlagged } from './flagged';

const CHECKBOX_CLASS = 'master-plugin-kept';

/**
 * A checkbox on each note's `created` row, in Obsidian's own checkbox
 * style: ticked while the date is the day the file was created, or kept,
 * so the warning that it isn't stays off. Obsidian redraws the rows on every change,
 * so they are watched and the checkbox added again.
 */
export class KeptCheckbox extends Component {
	private frame = 0;

	constructor(private readonly app: App) {
		super();
	}

	onload(): void {
		const observer = new MutationObserver(() => this.scheduleSync());
		observer.observe(this.app.workspace.containerEl, { childList: true, subtree: true });
		this.register(() => {
			observer.disconnect();
			window.cancelAnimationFrame(this.frame);
			for (const view of this.views()) view.containerEl.querySelectorAll(`.${CHECKBOX_CLASS}`).forEach((el) => el.remove());
		});
		this.register(onKeptChange(() => this.sync()));
		// Obsidian may redraw the row before it has read the new date.
		this.registerEvent(this.app.metadataCache.on('changed', () => this.scheduleSync()));
		this.app.workspace.onLayoutReady(() => this.sync());
	}

	private views(): MarkdownView[] {
		return this.app.workspace
			.getLeavesOfType('markdown')
			.flatMap((leaf) => (leaf.view instanceof MarkdownView ? [leaf.view] : []));
	}

	/** Once a frame at most: typing changes the note's DOM constantly. */
	private scheduleSync(): void {
		if (this.frame) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = 0;
			this.sync();
		});
	}

	private isTicked({ file }: MarkdownView): boolean {
		if (!file) return false;
		const { [CREATED]: created, [MODIFIED]: modified } = this.frontmatter(file);
		return matchesFile(file, created, modified) || (typeof created === 'string' && wasFlagged(this.app, file.path, created));
	}

	private frontmatter(file: TFile): Record<string, unknown> {
		return this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
	}

	private setKept({ file }: MarkdownView, kept: boolean): void {
		if (!file) return;
		const created = this.frontmatter(file)[CREATED];
		if (kept && typeof created === 'string') rememberFlag(this.app, file.path, created);
		else forgetFlag(this.app, file.path);
		this.sync(); // A matching date stays ticked.
	}

	sync(): void {
		for (const view of this.views()) {
			const ticked = this.isTicked(view);
			view.containerEl.querySelectorAll<HTMLElement>(`.metadata-property[data-property-key="${CREATED}"]`).forEach((row) => {
				let checkbox = row.querySelector<HTMLInputElement>(`.${CHECKBOX_CLASS}`);
				if (!checkbox) {
					checkbox = row.createEl('input', { type: 'checkbox', cls: ['metadata-input-checkbox', CHECKBOX_CLASS] });
					setTooltip(checkbox, "Keep this date: don't warn that it is not the day the file was created");
					checkbox.addEventListener('change', (event) => this.setKept(view, (event.currentTarget as HTMLInputElement).checked));
				}
				if (checkbox.checked !== ticked) checkbox.checked = ticked;
			});
		}
	}
}
