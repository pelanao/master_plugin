import type { SettingDefinitionItem } from 'obsidian';
import { FeatureModule } from '../feature-module';
import { CODE_BLOCK_LANGUAGE, parseBlock, StructureBlock } from './block';
import { registerCodeBlock } from './code-block';
import type { LiveViewer } from './drawing';
import { registerStructureFileView } from './file-view';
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
	/** Undoes the file view while it's registered. */
	private removeFileView: (() => void) | null = null;

	onload(): void {
		this.register(
			registerCodeBlock(this.app, CODE_BLOCK_LANGUAGE, (source, el, ctx) => {
				const block = new StructureBlock(
					el,
					this.app,
					parseBlock(source),
					ctx.sourcePath,
					() => this.settings,
					this.viewerFiles,
				);
				block.register(() => this.viewers.delete(block));
				this.viewers.add(block);
				ctx.addChild(block);
			}),
		);
		this.shown = { ...this.settings };
		this.running = true;
		this.syncFileView();
	}

	onunload(): void {
		this.running = false;
		this.syncFileView();
		for (const viewer of [...this.viewers]) viewer.shutDown();
	}

	settingDefinitions(): SettingDefinitionItem[] {
		return macromoleculeViewerSettingDefinitions(this.settings, async () => {
			await this.saveSettings();
			this.syncFileView();
			this.updateViewers();
		});
	}

	private updateViewers(): void {
		if (!this.running) return;
		for (const viewer of this.viewers) viewer.settingsChanged(this.shown);
		this.shown = { ...this.settings };
	}

	/** Register the file view while the module runs with its switch on, and only then. */
	private syncFileView(): void {
		const wanted = this.running && this.settings.openFiles;
		if (wanted && !this.removeFileView) {
			this.removeFileView = registerStructureFileView(this.app, () => this.settings, this.viewers, this.viewerFiles);
		} else if (!wanted && this.removeFileView) {
			this.removeFileView();
			this.removeFileView = null;
		}
	}
}
