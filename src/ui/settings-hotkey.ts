import { App, Scope } from 'obsidian';
import { commandHotkeys, formatHotkey, pressedHotkey } from './command-hotkeys';

/*
 * The settings window has its own keys, without the app's hotkeys, so a
 * command meant to work there runs its hotkeys itself, as changed on
 * Settings → Hotkeys. `app.setting.scope` isn't in Obsidian's public
 * typings; checked against Obsidian 1.15.1.
 */

/** Settings' key scope, if Obsidian has one. */
export function settingsScope(app: App): Scope | null {
	return (app as App & { setting?: { scope?: Scope } }).setting?.scope ?? null;
}

/** Run `run` when one of the command's hotkeys is pressed in settings. Returns the undo. */
export function addSettingsHotkey(app: App, scope: Scope, commandId: string, run: () => void): () => void {
	const handler = scope.register(null, null, (_evt, ctx) => {
		const pressed = formatHotkey(pressedHotkey(ctx));
		if (!commandHotkeys(app, commandId).some((h) => formatHotkey(h) === pressed)) return undefined;
		run();
		return false;
	});
	return () => scope.unregister(handler);
}
