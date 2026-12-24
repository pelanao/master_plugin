import { App, MarkdownRenderChild, Platform, SettingDefinitionItem, TFile } from 'obsidian';
import { setUpNumberInput } from '../../ui/number-input';
import { settingRow } from '../../ui/setting-definitions';
import { FeatureModule } from '../feature-module';
import { registerEmbeds } from '../file-embeds';
import { registerFileTabs } from '../file-tabs';
import { addEditorExtension } from '../plugin-parts';
import { HTML_EXTENSIONS, HTML_ICON, HTML_VIEW_TYPE, HtmlFileView } from './file-view';
import { pastePage } from './paste';
import { addFrame, sandboxedDocument } from './sandbox';

export interface HtmlWidgetsSettings {
	height: number;
}

export const DEFAULT_HTML_WIDGETS_SETTINGS: HtmlWidgetsSettings = { height: 500 };

export function htmlWidgetsSettingDefinitions(settings: HtmlWidgetsSettings, save: () => Promise<void>): SettingDefinitionItem[] {
	return [
		settingRow('Widget height', 'Height of every widget, in pixels. Widgets too big for their space are rearranged and shrunk to fit.', (row) =>
			row.addText((text) =>
				setUpNumberInput(row, text, { min: 50, max: 2000, decimals: 0, digits: 4 }, () => settings.height, async (value) => {
					settings.height = value;
					await save();
				}),
			),
		),
	];
}

/** Runs embedded HTML files, cut off from the vault and the network (see sandbox.ts), and opens them in a tab to preview and edit. */
export class HtmlWidgetsModule extends FeatureModule<HtmlWidgetsSettings> {
	readonly id = 'html-widgets';
	readonly name = 'HTML widgets';
	readonly icon = HTML_ICON;
	readonly description =
		`Run HTML files embedded in notes, like ![[file.html]], scripts included, without access to your vault or files. Pasting a whole HTML page into a note saves it as a file, where your attachments go, and embeds it. Opening an HTML file shows its preview, with a button to edit its code. While editing, hold ${Platform.isMacOS ? 'Cmd' : 'Ctrl'} and scroll to move the whole tab, down to its backlinks. Requests to the internet are blocked, so anything a widget loads from there is missing. A faulty script can still freeze Obsidian: use only HTML you trust.`;
	readonly defaultSettings = DEFAULT_HTML_WIDGETS_SETTINGS;

	/** Widgets in notes, removed when the module turns off. */
	private readonly widgets = new Set<Widget>();

	onload(): void {
		this.register(() => {
			for (const widget of [...this.widgets]) widget.unload();
		});
		this.register(
			registerFileTabs(this.app, {
				module: this.name,
				type: HTML_VIEW_TYPE,
				icon: HTML_ICON,
				extensions: HTML_EXTENSIONS,
				create: (leaf) => new HtmlFileView(leaf),
				keepTabs: () => this.pluginReloads(),
			}),
		);
		this.register(
			registerEmbeds(
				this.app,
				(extension) => {
					const added = addEditorExtension(this.plugin, extension);
					return () => added.remove();
				},
				{
					extensions: HTML_EXTENSIONS,
					hostClass: 'master-plugin-html-embed',
					create: (el, file) => {
						const widget = new Widget(el, this.app, file, this.settings.height);
						widget.register(() => this.widgets.delete(widget));
						this.widgets.add(widget);
						return widget;
					},
				},
			),
		);
		this.registerEvent(
			this.app.workspace.on('editor-paste', (evt, editor, info) => pastePage(this.app, evt, editor, info.file?.path ?? '')),
		);
	}

	settingDefinitions(): SettingDefinitionItem[] {
		return htmlWidgetsSettingDefinitions(this.settings, async () => {
			await this.saveSettings();
			for (const widget of this.widgets) widget.setHeight(this.settings.height);
		});
	}
}

/** Runs `file` in `containerEl`, again each time the file changes. */
class Widget extends MarkdownRenderChild {
	private frameEl: HTMLElement | null = null;

	constructor(
		containerEl: HTMLElement,
		private readonly app: App,
		private readonly file: TFile,
		private height: number,
	) {
		super(containerEl);
	}

	onload(): void {
		this.frameEl = addFrame(this.containerEl, this);
		this.setHeight(this.height);
		this.registerEvent(this.app.vault.on('modify', (file) => file === this.file && void this.run()));
		void this.run();
	}

	setHeight(height: number): void {
		this.height = height;
		this.frameEl?.setCssProps({ '--master-plugin-widget-height': `${height}px` });
	}

	private async run(): Promise<void> {
		const html = await this.app.vault.cachedRead(this.file);
		this.frameEl?.setAttribute('srcdoc', sandboxedDocument(html));
	}
}
