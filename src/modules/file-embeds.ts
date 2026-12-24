import type { Extension } from '@codemirror/state';
import { EditorView, PluginValue, ViewPlugin } from '@codemirror/view';
import {
	App,
	editorInfoField,
	getLinkpath,
	MarkdownPostProcessor,
	MarkdownPreviewRenderer,
	MarkdownRenderChild,
	TFile,
} from 'obsidian';
import { embedDropped } from './drop-embed';

/** Files whose embeds a module draws itself. */
export interface EmbedKind {
	/** Lowercase. */
	extensions: string[];
	/** On the element a viewer goes in, for styles.css. */
	hostClass: string;
	/** An unloaded viewer drawing `file` in `el`; the caller loads and unloads it. */
	create(el: HTMLElement, file: TFile, sourcePath: string): MarkdownRenderChild;
}

/** Obsidian's classes for an embed of a file type it can't show; taken off while a viewer replaces it. */
const GENERIC_EMBED = ['file-embed', 'mod-generic'];

/** The file of this kind `embedEl` (an `.internal-embed`) shows, if it shows one. */
function embeddedFile(app: App, { extensions }: EmbedKind, embedEl: HTMLElement, sourcePath: string): TFile | null {
	const src = embedEl.getAttribute('src');
	const file = src ? app.metadataCache.getFirstLinkpathDest(getLinkpath(src), sourcePath) : null;
	return file && extensions.includes(file.extension.toLowerCase()) ? file : null;
}

/**
 * The element a viewer goes in, inside an embed. Clicks stay in it: on
 * the embed, Obsidian would open the file or, in Live Preview, select the
 * embed's text (it skips `.interactive-child`).
 */
function viewerHost(embedEl: HTMLElement, { hostClass }: EmbedKind): HTMLElement {
	const hostEl = embedEl.createDiv(`${hostClass} interactive-child`);
	hostEl.addEventListener('click', (evt) => evt.stopPropagation());
	return hostEl;
}

/**
 * `![[file.pdb]]` embeds, for each of the kind's extensions, draw a viewer, in
 * reading view and Live Preview, with public API only, and dropping such a
 * file into a note embeds it. Returns how to undo it, which puts
 * Obsidian's own embeds back.
 */
export function registerEmbeds(
	app: App,
	addEditorExtension: (extension: Extension) => () => void,
	kind: EmbedKind,
): () => void {
	// Obsidian runs post-processors before it loads a section's embeds, and skips those marked is-loaded.
	const postProcessor: MarkdownPostProcessor = (el, ctx) => {
		for (const embedEl of el.findAll('.internal-embed')) {
			const file = embeddedFile(app, kind, embedEl, ctx.sourcePath);
			if (!file || embedEl.hasClass('is-loaded')) continue;
			embedEl.addClass('is-loaded');
			embedEl.empty(); // the link text Obsidian shows until it loads the embed, which it now won't
			ctx.addChild(kind.create(viewerHost(embedEl, kind), file, ctx.sourcePath));
		}
	};
	MarkdownPreviewRenderer.registerPostProcessor(postProcessor);
	const removeExtension = addEditorExtension([
		ViewPlugin.define((view) => new LivePreviewEmbeds(app, view, kind)),
		embedDropped(kind.extensions),
	]);
	app.workspace.trigger('post-processor-change');
	return () => {
		removeExtension();
		MarkdownPreviewRenderer.unregisterPostProcessor(postProcessor);
		app.workspace.trigger('post-processor-change');
	};
}

/**
 * In Live Preview, Obsidian draws an embed it can't show as a file name
 * box. Once one for a file of this kind is on the page, this puts a viewer in
 * its place; the viewer goes when the embed leaves the page (an edit, or
 * scrolled far away) or this goes, which puts the box back.
 */
export class LivePreviewEmbeds implements PluginValue {
	/** Each embed taken over, with its viewer. */
	private readonly viewers = new Map<HTMLElement, { hostEl: HTMLElement; viewer: MarkdownRenderChild }>();
	private readonly observer = new MutationObserver(() => this.refresh());

	constructor(
		private readonly app: App,
		private readonly view: EditorView,
		private readonly kind: EmbedKind,
	) {
		this.observer.observe(view.contentDOM, { childList: true, subtree: true });
		this.refresh();
	}

	destroy(): void {
		this.observer.disconnect();
		for (const embedEl of [...this.viewers.keys()]) this.giveBack(embedEl);
	}

	/** Back to Obsidian's file name box, which is taken over again if it's on the page again. */
	private giveBack(embedEl: HTMLElement): void {
		const taken = this.viewers.get(embedEl);
		if (!taken) return;
		taken.viewer.unload();
		taken.hostEl.remove();
		embedEl.addClass(...GENERIC_EMBED);
		this.viewers.delete(embedEl);
	}

	private refresh(): void {
		// The editor can take an embed off the page and put it back (when lines above it change).
		for (const embedEl of [...this.viewers.keys()]) {
			if (!embedEl.isConnected) this.giveBack(embedEl);
		}
		const sourcePath = this.view.state.field(editorInfoField, false)?.file?.path ?? '';
		for (const embedEl of this.view.contentDOM.findAll('.internal-embed')) {
			if (!GENERIC_EMBED.every((cls) => embedEl.hasClass(cls))) continue;
			const file = embeddedFile(this.app, this.kind, embedEl, sourcePath);
			if (!file) continue;
			embedEl.removeClass(...GENERIC_EMBED);
			const hostEl = viewerHost(embedEl, this.kind);
			const viewer = this.kind.create(hostEl, file, sourcePath);
			this.viewers.set(embedEl, { hostEl, viewer });
			viewer.load();
		}
	}
}
