import { MarkdownPreviewRenderer, MarkdownRenderChild, SettingDefinitionItem } from 'obsidian';
import { setUpNumberInput } from '../../ui/number-input';
import { settingRow } from '../../ui/setting-definitions';
import { FeatureModule } from '../feature-module';
import { SANDBOX, sandboxedDocument } from './sandbox';

/** Language of the code blocks shown as widgets. */
const LANGUAGE = 'html-widget';

export interface HtmlWidgetsSettings {
	height: number;
}

export const DEFAULT_HTML_WIDGETS_SETTINGS: HtmlWidgetsSettings = { height: 500 };

export function htmlWidgetsSettingDefinitions(settings: HtmlWidgetsSettings, save: () => Promise<void>): SettingDefinitionItem[] {
	return [
		settingRow('Widget height', 'Height of every widget, in pixels. Taller widgets scroll.', (row) =>
			row.addText((text) =>
				setUpNumberInput(row, text, { min: 50, max: 2000, decimals: 0, digits: 4 }, () => settings.height, async (value) => {
					settings.height = value;
					await save();
				}),
			),
		),
	];
}

type ShowBlock = Parameters<typeof MarkdownPreviewRenderer.createCodeBlockPostProcessor>[1];

/** Live Preview's side of code blocks; not in Obsidian's public typings (checked against 1.16.2). */
const livePreview = MarkdownPreviewRenderer as unknown as {
	registerCodeBlockPostProcessor(language: string, show: ShowBlock): void;
	unregisterCodeBlockPostProcessor(language: string): void;
};

/** Runs the HTML in `html-widget` code blocks, cut off from the vault and the network (see sandbox.ts). */
export class HtmlWidgetsModule extends FeatureModule<HtmlWidgetsSettings> {
	readonly id = 'html-widgets';
	readonly name = 'HTML widgets';
	readonly icon = 'app-window';
	readonly description =
		`Run HTML pasted in a code block that starts with \`\`\`${LANGUAGE}, scripts included, without access to your vault or files. Requests to the internet are blocked, so anything a widget loads from there is missing. A faulty script can still freeze Obsidian: paste only HTML you trust.`;
	readonly defaultSettings = DEFAULT_HTML_WIDGETS_SETTINGS;

	/** Widgets in notes, removed when the module turns off. */
	private readonly widgets = new Set<Widget>();

	onload(): void {
		const show: ShowBlock = (html, el, ctx) => {
			const widget = new Widget(el, html, this.settings.height);
			widget.register(() => this.widgets.delete(widget));
			this.widgets.add(widget);
			ctx.addChild(widget);
		};
		// What Plugin.registerMarkdownCodeBlockProcessor does, which can't be undone before the plugin unloads.
		const processor = MarkdownPreviewRenderer.createCodeBlockPostProcessor(LANGUAGE, show);
		const redrawNotes = () => this.app.workspace.trigger('post-processor-change');
		this.register(() => {
			livePreview.unregisterCodeBlockPostProcessor(LANGUAGE);
			MarkdownPreviewRenderer.unregisterPostProcessor(processor);
			for (const widget of [...this.widgets]) widget.unload();
			redrawNotes();
		});
		MarkdownPreviewRenderer.registerPostProcessor(processor);
		livePreview.registerCodeBlockPostProcessor(LANGUAGE, show);
		redrawNotes();
	}

	settingDefinitions(): SettingDefinitionItem[] {
		return htmlWidgetsSettingDefinitions(this.settings, async () => {
			await this.saveSettings();
			for (const widget of this.widgets) widget.setHeight(this.settings.height);
		});
	}
}

class Widget extends MarkdownRenderChild {
	private frameEl: HTMLElement | null = null;

	constructor(
		containerEl: HTMLElement,
		private readonly html: string,
		private height: number,
	) {
		super(containerEl);
	}

	onload(): void {
		this.frameEl = this.containerEl.createEl('iframe', {
			cls: 'master-plugin-html-widget',
			attr: { sandbox: SANDBOX, srcdoc: sandboxedDocument(this.html) },
		});
		this.setHeight(this.height);
	}

	onunload(): void {
		this.frameEl?.remove(); // Stops its scripts.
	}

	setHeight(height: number): void {
		this.height = height;
		this.frameEl?.setCssProps({ '--master-plugin-widget-height': `${height}px` });
	}
}
