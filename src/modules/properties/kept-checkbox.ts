import { App, Component, MarkdownView, setTooltip } from 'obsidian';
import { CREATED } from './dater';
import { forgetFlag, onKeptChange, rememberFlag, wasFlagged } from './flagged';

const CHECKBOX_CLASS = 'master-plugin-kept';

/**
 * A checkbox on each note's `created` row, in Obsidian's own checkbox
 * style: ticked while the date is kept, so its "after the file was
 * created" warning stays off. Obsidian redraws the rows on every change,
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

	/** The note's `created`, as text, if it's kept; else null. */
	private keptDate(view: MarkdownView): string | null {
		const created = this.createdOf(view);
		return created !== null && wasFlagged(this.app, view.file!.path, created) ? created : null;
	}

	private createdOf(view: MarkdownView): string | null {
		const created = view.file && (this.app.metadataCache.getFileCache(view.file)?.frontmatter?.[CREATED] as unknown);
		return typeof created === 'string' ? created : null;
	}

	private setKept(view: MarkdownView, kept: boolean): void {
		const created = this.createdOf(view);
		if (!view.file) return;
		if (kept && created !== null) rememberFlag(this.app, view.file.path, created);
		else forgetFlag(this.app, view.file.path);
	}

	sync(): void {
		for (const view of this.views()) {
			const kept = this.keptDate(view) !== null;
			view.containerEl.querySelectorAll<HTMLElement>(`.metadata-property[data-property-key="${CREATED}"]`).forEach((row) => {
				let checkbox = row.querySelector<HTMLInputElement>(`.${CHECKBOX_CLASS}`);
				if (!checkbox) {
					checkbox = row.createEl('input', { type: 'checkbox', cls: ['metadata-input-checkbox', CHECKBOX_CLASS] });
					setTooltip(checkbox, "Keep this date: don't warn that it is after the file was created");
					checkbox.addEventListener('change', (event) => this.setKept(view, (event.currentTarget as HTMLInputElement).checked));
				}
				if (checkbox.checked !== kept) checkbox.checked = kept;
			});
		}
	}
}
