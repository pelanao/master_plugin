import type { Extension } from '@codemirror/state';
import type { App, Component } from 'obsidian';

/** Add an editor extension; returns what removes it. */
export type AddExtension = (extension: Extension) => () => void;

/** What a feature gets to work with. */
export interface FeatureContext<K extends string = string> {
	app: App;
	/** The Commands page's switches, read live. */
	settings: Readonly<Record<K, boolean>>;
	addExtension: AddExtension;
	/** The full ID of one of the Commands module's commands, by its short ID. */
	commandId: (id: string) => string;
}

/** One switch on the Commands page, and the component that does the work while it's on. */
export interface Feature<K extends string> {
	key: K;
	name: string;
	desc: string;
	start(context: FeatureContext<K>): Component;
	/** Switches that only matter while this one is on, shown under it. */
	options?: { key: K; name: string; desc: string }[];
}
