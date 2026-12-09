import type { App, Command, EditorSuggest, SettingDefinitionItem } from 'obsidian';
import { FeatureModule } from '../feature-module';
import { addEditorExtension } from '../plugin-parts';
import { BlockOptions, StructureBlock } from './block';
import type { LiveViewer } from './drawing';
import { registerEmbeds } from './embed';
import { StructureEmbedSuggest } from './embed-command';
import { registerStructureFileView, StructureFileView } from './file-view';
import type { ViewerLook } from './looks';
import {
	DEFAULT_MACROMOLECULE_VIEWER_SETTINGS,
	macromoleculeViewerSettingDefinitions,
	MacromoleculeViewerSettings,
} from './settings';
import { ViewerFiles } from './viewer-files';

/**
 * Draws 3D protein structures and molecules from PDB, mmCIF, BinaryCIF and SDF files in the vault, with
 * their switches on, in `![[1crn.pdb]]` embeds and in a tab. Embeds, not
 * code blocks, so Obsidian updates the link when the file is renamed.
 *
 * Reads only the linked file; makes no network requests.
 */
export class MacromoleculeViewerModule extends FeatureModule<MacromoleculeViewerSettings> {
	readonly id = 'macromolecule-viewer';
	readonly name = 'Macromolecule viewer';
	readonly icon = 'dna';
	readonly description =
		'Show 3D structures from PDB, mmCIF, BinaryCIF and SDF files, in embeds and in a tab.';
	readonly defaultSettings = DEFAULT_MACROMOLECULE_VIEWER_SETTINGS;

	/** Viewers on screen (embeds and tabs): updated on settings changes, closed when the module turns off. */
	private readonly viewers = new Set<LiveViewer>();
	readonly viewerFiles = new ViewerFiles(
		(path) => this.app.vault.adapter.readBinary(path),
		this.plugin.manifest.dir ?? '',
	);
	/** Settings as the viewers on screen last saw them. */
	private shown!: MacromoleculeViewerSettings;
	private running = false;
	/** Embed structure's list of files, while the module runs. */
	private embedSuggest: StructureEmbedSuggest | null = null;
	/** While unloading: structure tabs stay open for Obsidian to reopen (see onunload). */
	private keepTabs = false;
	/** The file view and the embeds, each registered while the module runs with its switch on. */
	private readonly fileView = new WhileWanted(() =>
		registerStructureFileView(
			this.app,
			() => this.settings,
			this.viewers,
			this.viewerFiles,
			(look) => this.setLook(look),
			() => this.keepTabs,
		),
	);
	private readonly embeds = new WhileWanted(() =>
		registerEmbeds(
			this.app,
			(extension) => {
				const added = addEditorExtension(this.plugin, extension);
				return () => added.remove();
			},
			(el, options, sourcePath) =>
				this.newViewer(el, options, sourcePath),
		),
	);

	onload(): void {
		this.embedSuggest = addFirstEditorSuggest(this.app, new StructureEmbedSuggest(this.app));
		this.shown = { ...this.settings };
		this.running = true;
		this.syncSwitches();
	}

	/**
	 * Like Obsidian for its plugins' views (checked against 1.15.1): when the
	 * plugin unloads but isn't turned off by the user (Reload, quitting),
	 * structure tabs stay open, and Obsidian reopens them once the view is
	 * registered again. Switching the module off closes them.
	 */
	onunload(): void {
		if (this.embedSuggest) removeEditorSuggest(this.app, this.embedSuggest);
		this.embedSuggest = null;
		const userDisabled = (this.plugin as { _userDisabled?: boolean })._userDisabled === true;
		this.keepTabs = this.plugin.modules.isRunning(this) && !userDisabled;
		this.running = false;
		this.syncSwitches();
		for (const viewer of [...this.viewers]) {
			if (!(this.keepTabs && viewer instanceof StructureFileView)) viewer.shutDown();
		}
		this.keepTabs = false;
	}

	/** Width and height in a note share `heightUnit` now and the viewer fills the structure tab, so `widthUnit` and the tab height saved before are dropped. */
	upgradeSettings(
		saved: Partial<MacromoleculeViewerSettings>,
	): Partial<MacromoleculeViewerSettings> {
		const {
			widthUnit,
			tabHeightUnit,
			tabHeight,
			tabHeightPercent,
			...kept
		} = saved as Record<string, unknown>;
		// The Standard and Image looks were removed: they fall back to the default.
		if (kept.look === 'standard' || kept.look === 'image') delete kept.look;
		return kept;
	}

	protected defineCommands(): Command[] {
		return [
			{
				id: 'embed-structure',
				name: 'Embed structure',
				hotkeys: [{ modifiers: ['Alt'], key: 'L' }],
				editorCallback: (editor) => this.embedSuggest?.begin(editor),
			},
		];
	}

	settingDefinitions(): SettingDefinitionItem[] {
		return macromoleculeViewerSettingDefinitions(
			this.settings,
			async () => {
				await this.saveSettings();
				this.syncSwitches();
				this.updateViewers();
			},
		);
	}

	private async setLook(look: ViewerLook): Promise<void> {
		this.settings.look = look;
		await this.saveSettings();
		this.updateViewers();
	}

	private updateViewers(): void {
		if (!this.running) return;
		for (const viewer of this.viewers) viewer.settingsChanged(this.shown);
		this.shown = { ...this.settings };
	}

	private syncSwitches(): void {
		this.fileView.sync(this.running && this.settings.openFiles);
		this.embeds.sync(this.running && this.settings.embeds);
	}

	/** A viewer kept up to date with the settings until it unloads; not loaded yet. */
	private newViewer(
		el: HTMLElement,
		options: BlockOptions,
		sourcePath: string,
	): StructureBlock {
		const viewer = new StructureBlock(
			el,
			this.app,
			options,
			sourcePath,
			() => this.settings,
			this.viewerFiles,
		);
		viewer.register(() => this.viewers.delete(viewer));
		this.viewers.add(viewer);
		return viewer;
	}
}

/** Something added by `add` (which returns how to undo it) only while it's wanted. */
class WhileWanted {
	private undo: (() => void) | null = null;

	constructor(private readonly add: () => () => void) {}

	sync(wanted: boolean): void {
		if (wanted && !this.undo) {
			this.undo = this.add();
		} else if (!wanted && this.undo) {
			this.undo();
			this.undo = null;
		}
	}
}

/** Obsidian's list of editor suggests (checked against 1.15.1); the first whose trigger matches is shown. */
interface EditorSuggests {
	suggests: EditorSuggest<unknown>[];
	removeSuggest(suggest: EditorSuggest<unknown>): void;
}

function editorSuggests(app: App): EditorSuggests {
	return (app.workspace as unknown as { editorSuggest: EditorSuggests }).editorSuggest;
}

/** Ahead of Obsidian's own: `registerEditorSuggest` adds it last, where Obsidian's link suggestions answer `![[` first. */
function addFirstEditorSuggest<T extends EditorSuggest<unknown>>(app: App, suggest: T): T {
	editorSuggests(app).suggests.unshift(suggest);
	return suggest;
}

function removeEditorSuggest(app: App, suggest: EditorSuggest<unknown>): void {
	editorSuggests(app).removeSuggest(suggest);
}
