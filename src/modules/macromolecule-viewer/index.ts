import type { SettingDefinitionItem } from 'obsidian';
import { FeatureModule } from '../feature-module';
import { addEditorExtension } from '../plugin-parts';
import {
	BlockOptions,
	CODE_BLOCK_LANGUAGE,
	parseBlock,
	StructureBlock,
} from './block';
import { registerCodeBlock } from './code-block';
import type { LiveViewer } from './drawing';
import { registerEmbeds } from './embed';
import { registerStructureFileView } from './file-view';
import type { ViewerLook } from './looks';
import {
	DEFAULT_MACROMOLECULE_VIEWER_SETTINGS,
	macromoleculeViewerSettingDefinitions,
	MacromoleculeViewerSettings,
} from './settings';
import { ViewerFiles } from './viewer-files';

/**
 * Draws 3D protein structures from PDB and mmCIF files in the vault,
 * in a code block:
 *
 *     ```molecule
 *     file: [[1crn.pdb]]
 *     style: cartoon
 *     ```
 *
 * and, with their switches on, in `![[1crn.pdb]]` embeds and in a tab.
 *
 * Reads only the linked file; makes no network requests.
 */
export class MacromoleculeViewerModule extends FeatureModule<MacromoleculeViewerSettings> {
	readonly id = 'macromolecule-viewer';
	readonly name = 'Macromolecule viewer';
	readonly icon = 'dna';
	readonly description =
		'Show 3D structures of proteins from PDB and mmCIF files in the vault, in a "molecule" code block.';
	readonly defaultSettings = DEFAULT_MACROMOLECULE_VIEWER_SETTINGS;

	/** Viewers on screen (code blocks and tabs): updated on settings changes, closed when the module turns off. */
	private readonly viewers = new Set<LiveViewer>();
	readonly viewerFiles = new ViewerFiles(
		(path) => this.app.vault.adapter.readBinary(path),
		this.plugin.manifest.dir ?? '',
	);
	/** Settings as the viewers on screen last saw them. */
	private shown!: MacromoleculeViewerSettings;
	private running = false;
	/** The file view and the embeds, each registered while the module runs with its switch on. */
	private readonly fileView = new WhileWanted(() =>
		registerStructureFileView(
			this.app,
			() => this.settings,
			this.viewers,
			this.viewerFiles,
			(look) => this.setLook(look),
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
		this.register(
			registerCodeBlock(
				this.app,
				CODE_BLOCK_LANGUAGE,
				(source, el, ctx) => {
					ctx.addChild(
						this.newViewer(el, parseBlock(source), ctx.sourcePath),
					);
				},
			),
		);
		this.shown = { ...this.settings };
		this.running = true;
		this.syncSwitches();
	}

	onunload(): void {
		this.running = false;
		this.syncSwitches();
		for (const viewer of [...this.viewers]) viewer.shutDown();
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
		return kept;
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
		options: BlockOptions | string,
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
