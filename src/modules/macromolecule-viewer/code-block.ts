import { App, MarkdownPostProcessorContext, MarkdownPreviewRenderer } from 'obsidian';

type Handler = (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => void;

/** Not in the public typings; Live Preview reads code block handlers from here. */
interface RendererInternals {
	registerCodeBlockPostProcessor?(language: string, handler: Handler): void;
	unregisterCodeBlockPostProcessor?(language: string): void;
}

/*
 * Plugin.registerMarkdownCodeBlockProcessor only unregisters when the whole
 * plugin unloads, and registering the same language twice throws. So this
 * does what that method does (checked against Obsidian 1.15.1) and returns
 * the way to undo it, for a module that can be switched off and on.
 */
export function registerCodeBlock(app: App, language: string, handler: Handler): () => void {
	const renderer = MarkdownPreviewRenderer as typeof MarkdownPreviewRenderer & RendererInternals;
	const postProcessor = MarkdownPreviewRenderer.createCodeBlockPostProcessor(language, handler);
	MarkdownPreviewRenderer.registerPostProcessor(postProcessor);
	renderer.registerCodeBlockPostProcessor?.(language, handler);
	app.workspace.trigger('post-processor-change');
	return () => {
		renderer.unregisterCodeBlockPostProcessor?.(language);
		MarkdownPreviewRenderer.unregisterPostProcessor(postProcessor);
		app.workspace.trigger('post-processor-change');
	};
}
