import type { App, Plugin } from 'obsidian';

/** The settings window API. It works, but isn't in Obsidian's public typings. */
interface SettingsWindow {
	open(): void;
	openTabById(id: string): void;
}

/** Open the Obsidian settings window on this plugin's tab. */
export function openPluginSettings(plugin: Plugin): void {
	const setting = (plugin.app as App & { setting?: SettingsWindow }).setting;
	if (!setting) return;
	setting.open();
	setting.openTabById(plugin.manifest.id);
}
