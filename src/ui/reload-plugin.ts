import { App, Notice, Plugin } from 'obsidian';
import { openSettingsTab } from './open-settings';

/*
 * Obsidian's plugin manager isn't in the public typings. These are the
 * same calls the Community plugins toggle makes (checked against
 * Obsidian 1.15.1), without saving anything to the enabled-plugins list.
 */
interface PluginManager {
	disablePlugin?(id: string): Promise<void>;
	enablePlugin?(id: string): Promise<boolean>;
	loadManifest?(dir: string): Promise<void>;
}

/**
 * Turn the plugin off and on again, so Obsidian loads the latest
 * main.js, styles.css and manifest.json from disk. Reopens the plugin's
 * settings page afterwards.
 */
export async function reloadPlugin(plugin: Plugin): Promise<void> {
	// Keep what's needed afterwards: `plugin` is the old copy once unloaded.
	const app: App = plugin.app;
	const { id, dir } = plugin.manifest;
	const manager = (app as App & { plugins?: PluginManager }).plugins;

	if (!manager?.disablePlugin || !manager.enablePlugin) {
		new Notice(
			"Couldn't reload here. Turn the plugin off and on in community plugins settings.",
		);
		return;
	}

	await manager.disablePlugin(id);
	if (dir && manager.loadManifest) await manager.loadManifest(dir);
	const loaded = await manager.enablePlugin(id);

	if (loaded) {
		new Notice('Master plugin reloaded.');
		openSettingsTab(app, id);
	} else {
		new Notice(
			"Master plugin didn't load. Check the developer console for errors.",
		);
	}
}
