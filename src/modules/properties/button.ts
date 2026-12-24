import { App, Component, MarkdownView, setTooltip, TFile } from 'obsidian';
import { afterShowCommands, redirectAddAlias } from './add-alias';

/** On a view's container while its properties are shown; styles.css shows them. */
const SHOWN_CLASS = 'master-plugin-show-properties';
/** Paths of notes whose properties were shown when the plugin unloaded, so a reload keeps them shown. */
const SHOWN_KEY = 'master-plugin-shown-properties';

/** Obsidian internals the add-alias redirect uses. */
interface PropertiesView {
	editMode?: { sourceMode?: boolean };
	metadataEditor?: { addProperty(key: string): void };
}

interface VaultConfig {
	getConfig?(key: string): unknown;
}

interface NoteView {
	file: TFile | null;
	containerEl: HTMLElement;
	addAction(icon: string, title: string, callback: () => void): HTMLElement;
}

/** A view's header button; properties start hidden for each note the view shows. */
export class PropertiesToggle {
	private readonly button: HTMLElement;
	private file: TFile | null = null;
	private shown = false;

	/** `onOpened` runs when you show the properties with the button. */
	constructor(
		private readonly view: NoteView,
		onOpened: (file: TFile) => void,
	) {
		this.button = view.addAction('info', 'Show properties', () => {
			this.setShown(!this.shown);
			if (this.shown && view.file) onOpened(view.file);
		});
	}

	sync(): void {
		if (this.view.file === this.file) return;
		this.file = this.view.file;
		this.setShown(false);
	}

	show(): void {
		this.setShown(true);
	}

	hide(): void {
		this.setShown(false);
	}

	get isShown(): boolean {
		return this.shown;
	}

	remove(): void {
		this.button.remove();
		this.view.containerEl.removeClass(SHOWN_CLASS);
	}

	private setShown(shown: boolean): void {
		this.shown = shown;
		this.view.containerEl.toggleClass(SHOWN_CLASS, shown);
		this.button.toggleClass('is-active', shown);
		setTooltip(this.button, shown ? 'Hide properties' : 'Show properties');
	}
}

/** An info button in each note's header that shows its hidden properties. */
export class PropertiesButton extends Component {
	private readonly toggles = new Map<MarkdownView, PropertiesToggle>();

	constructor(
		private readonly app: App,
		private readonly onOpened: (file: TFile) => void,
	) {
		super();
	}

	/** Hide the active note's properties while shown; for a command's checkCallback. */
	hideActive(checking: boolean): boolean {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const toggle = view && this.toggles.get(view);
		if (!toggle?.isShown) return false;
		if (!checking) toggle.hide();
		return true;
	}

	/** Show the active note's properties and scroll to them, at the top of the note. */
	showActive(): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view) return;
		this.toggles.get(view)?.show();
		view.currentMode.applyScroll(0);
	}

	onload(): void {
		const { toggles } = this;
		const toRestore = new Set((this.app.loadLocalStorage(SHOWN_KEY) as string[] | null) ?? []);
		this.app.saveLocalStorage(SHOWN_KEY, null);
		this.register(() => {
			const shown = [...toggles].filter(([, toggle]) => toggle.isShown).flatMap(([view]) => view.file?.path ?? []);
			this.app.saveLocalStorage(SHOWN_KEY, shown.length ? shown : null);
			for (const toggle of toggles.values()) toggle.remove();
		});
		const syncAll = () => {
			const views = new Set<MarkdownView>();
			for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
				if (!(leaf.view instanceof MarkdownView)) continue;
				views.add(leaf.view);
				let toggle = toggles.get(leaf.view);
				if (!toggle) toggles.set(leaf.view, (toggle = new PropertiesToggle(leaf.view, this.onOpened)));
				toggle.sync();
				if (toRestore.has(leaf.view.file?.path ?? '')) toggle.show();
			}
			toRestore.clear(); // only the views open when the plugin loads
			for (const view of toggles.keys()) if (!views.has(view)) toggles.delete(view);
		};
		this.register(
			redirectAddAlias(this.app, (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				const toggle = view && toggles.get(view);
				const { editMode, metadataEditor } = (view ?? {}) as PropertiesView;
				const hidden = (this.app.vault as unknown as VaultConfig).getConfig?.('propertiesInDocument') === 'hidden';
				if (!toggle || !metadataEditor || !hidden || (view.getMode() === 'source' && editMode?.sourceMode)) return false;
				if (!checking) {
					this.showActive();
					metadataEditor.addProperty('aliases');
				}
				return true;
			}),
		);
		// After the redirect above, so it's undone first.
		this.register(
			afterShowCommands(this.app, () => {
				const file = this.app.workspace.getActiveFile();
				if (file) this.onOpened(file);
			}),
		);
		this.registerEvent(this.app.workspace.on('layout-change', syncAll));
		this.registerEvent(this.app.workspace.on('file-open', syncAll));
		this.app.workspace.onLayoutReady(syncAll);
	}
}
