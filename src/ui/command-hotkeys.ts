import {
	App,
	Hotkey,
	KeymapContext,
	Modifier,
	Platform,
	Scope,
	setIcon,
	setTooltip,
} from 'obsidian';

/*
 * Hotkey controls for a command, built like a row on Obsidian's own
 * Settings → Hotkeys page (same CSS classes, icons, labels and behaviour,
 * checked against Obsidian 1.15.1): each hotkey as a keycap with ✕ to
 * delete it, "Blank" when there's none, ↺ to restore the default after a
 * change, and ⊕ to record a new hotkey.
 *
 * Obsidian's hotkey manager isn't in the public typings, so it's checked
 * before use; without it, callers fall back to opening the Hotkeys page.
 */
interface HotkeyManager {
	getHotkeys(id: string): Hotkey[] | undefined;
	getDefaultHotkeys(id: string): Hotkey[] | undefined;
	setHotkeys(id: string, hotkeys: Hotkey[]): void;
	removeHotkeys(id: string): void;
	save(): Promise<void>;
}

const MODIFIER_ORDER: Modifier[] = ['Mod', 'Ctrl', 'Meta', 'Alt', 'Shift'];
const MAC_SYMBOLS: Record<Modifier, string> = {
	Mod: '⌘',
	Ctrl: '⌃',
	Meta: '⌘',
	Alt: '⌥',
	Shift: '⇧',
};
const OTHER_NAMES: Record<Modifier, string> = {
	Mod: 'Ctrl',
	Ctrl: 'Ctrl',
	Meta: 'Win',
	Alt: 'Alt',
	Shift: 'Shift',
};
const KEY_NAMES: Record<string, string> = {
	ArrowLeft: '←',
	ArrowRight: '→',
	ArrowUp: '↑',
	ArrowDown: '↓',
	' ': 'Space',
};

/** A hotkey as Obsidian shows it, e.g. "⌘ ⇧ V" on macOS, "Ctrl + Shift + V" elsewhere. */
export function formatHotkey(hotkey: Hotkey): string {
	const names = Platform.isMacOS ? MAC_SYMBOLS : OTHER_NAMES;
	const parts = MODIFIER_ORDER.filter((m) => hotkey.modifiers.includes(m)).map(
		(m) => names[m],
	);
	parts.push(keyName(hotkey.key));
	return parts.join(Platform.isMacOS ? ' ' : ' + ');
}

function keyName(key: string): string {
	const known = KEY_NAMES[key];
	if (known) return known;
	const spaced = key.replace(/([A-Z])/g, ' $1').trim();
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** The hotkey a key press makes, with ⌘ (macOS) or Ctrl (elsewhere) as Mod. */
export function pressedHotkey(ctx: KeymapContext): Hotkey {
	const modifiers = (ctx.modifiers ?? '')
		.split(',')
		.map((m) =>
			(Platform.isMacOS && m === 'Meta') || (!Platform.isMacOS && m === 'Ctrl')
				? 'Mod'
				: m,
		)
		.filter((m): m is Modifier => m.length > 0);
	return { modifiers, key: ctx.vkey };
}

/**
 * The hotkey for a key press, or null if Obsidian wouldn't accept it: a
 * key with no modifiers (other than F1–F12), or Shift plus a letter.
 */
function hotkeyFromKeyPress(ctx: KeymapContext): Hotkey | null {
	const { modifiers, key } = pressedHotkey(ctx);
	if (modifiers.length === 0 && !/^F[0-9]+$/i.test(key)) return null;
	if (modifiers.length === 1 && modifiers[0] === 'Shift' && /^[a-z]$/i.test(key)) {
		return null;
	}
	return { modifiers, key };
}

/** Builds hotkey controls and records new hotkeys, one command at a time. */
export class CommandHotkeys {
	private readonly manager: HotkeyManager | null;
	private readonly scope = new Scope();
	/** Command waiting for a key press, if any. */
	private customizing: string | null = null;
	/** Defaults to use for commands Obsidian doesn't know right now. */
	private readonly fallbackDefaults = new Map<string, Hotkey[]>();
	/**
	 * Names of the other commands with this hotkey (as `formatHotkey`
	 * shows it), for marking conflicts like Obsidian does.
	 */
	conflictsOf: (commandId: string, hotkey: string) => string[] = () => [];
	/** Called when a conflicting hotkey is clicked. */
	onConflictClick: (hotkey: Hotkey) => void = () => undefined;

	/** `onChange` redraws the page after any hotkey change. */
	constructor(
		private readonly app: App,
		private readonly onChange: () => void,
	) {
		this.manager = findHotkeyManager(app);

		// Any key press while recording: add it as a hotkey.
		this.scope.register(null, null, (evt, ctx) => {
			const id = this.customizing;
			const manager = this.manager;
			if (!id || !manager) return;
			const hotkey = hotkeyFromKeyPress(ctx);
			if (hotkey) {
				const hotkeys = (
					manager.getHotkeys(id) ??
					this.defaultsOf(id) ??
					[]
				).slice();
				const text = formatHotkey(hotkey);
				if (!hotkeys.some((h) => formatHotkey(h) === text)) {
					hotkeys.push(hotkey);
					manager.setHotkeys(id, hotkeys);
					void manager.save();
				}
				this.stop();
				this.onChange();
			}
			evt.preventDefault();
			evt.stopPropagation();
		});
		// Escape cancels recording.
		this.scope.register([], 'Escape', () => {
			if (!this.customizing) return;
			this.stop();
			this.onChange();
			return false;
		});
	}

	/** Whether Obsidian's hotkey manager is available to edit hotkeys here. */
	get available(): boolean {
		return this.manager !== null;
	}

	/**
	 * Add the hotkey controls for `commandId` to a setting's control area.
	 * `fallbackDefaults` are its default hotkeys for while it isn't
	 * registered (a feature that's off), since Obsidian then doesn't know
	 * them. Custom hotkeys are saved by command ID, registered or not.
	 */
	render(controlEl: HTMLElement, commandId: string, fallbackDefaults?: Hotkey[]): void {
		const manager = this.manager;
		if (!manager) return;

		this.setFallbackDefaults(commandId, fallbackDefaults);
		const { custom, defaults } = this.hotkeysOf(commandId);
		const keysEl = controlEl.createDiv('setting-command-hotkeys');

		const shown = custom ?? defaults ?? [];
		for (const hotkey of shown) {
			keysEl.createSpan('setting-hotkey', (keyEl) => {
				const text = formatHotkey(hotkey);
				const others = this.conflictsOf(commandId, text);
				if (others.length > 0) {
					keyEl.addClass('has-conflict');
					setTooltip(
						keyEl,
						others.length === 1
							? `This hotkey conflicts with “${others[0]}”`
							: `This hotkey conflicts with ${others.length} other commands`,
					);
					keyEl.addEventListener('click', (evt) => {
						if (!evt.defaultPrevented) this.onConflictClick(hotkey);
					});
				}
				keyEl.appendText(` ${text} `);
				keyEl.createSpan('setting-hotkey-icon setting-delete-hotkey', (del) => {
					setIcon(del, 'lucide-x');
					setTooltip(del, 'Delete hotkey');
					del.addEventListener('click', (evt) => {
						evt.preventDefault();
						void this.delete(commandId, hotkey, custom, defaults);
					});
				});
			});
		}

		if (this.customizing === commandId) {
			keysEl.createSpan({
				cls: 'setting-hotkey mod-active',
				text: 'Press hotkey...',
			});
		} else if (shown.length === 0) {
			keysEl.createSpan({ cls: 'setting-hotkey mod-empty', text: 'Blank' });
		}

		if (custom !== undefined) {
			controlEl.createSpan('clickable-icon setting-restore-hotkey-button', (el) => {
				setIcon(el, 'lucide-rotate-ccw');
				setTooltip(el, 'Restore default');
				el.addEventListener('click', () => {
					manager.removeHotkeys(commandId);
					void manager.save();
					this.onChange();
				});
			});
		}

		controlEl.createSpan('clickable-icon setting-add-hotkey-button', (el) => {
			setIcon(el, 'lucide-plus-circle');
			setTooltip(el, 'Customize this command');
			el.toggleClass('mod-active', this.customizing === commandId);
			el.addEventListener('click', () => this.start(commandId));
		});
	}

	/** Stop recording, if it was. Call when the page closes. */
	stop(): void {
		if (this.customizing === null) return;
		this.customizing = null;
		this.app.keymap.popScope(this.scope);
	}

	/** A command's hotkeys: `custom` if the user changed them, and its defaults. */
	hotkeysOf(commandId: string): { custom?: Hotkey[]; defaults?: Hotkey[] } {
		return {
			custom: this.manager?.getHotkeys(commandId),
			defaults: this.defaultsOf(commandId),
		};
	}

	/** Remember a command's defaults for while Obsidian doesn't know it. */
	setFallbackDefaults(commandId: string, defaults: Hotkey[] | undefined): void {
		if (defaults) this.fallbackDefaults.set(commandId, defaults);
	}

	private defaultsOf(commandId: string): Hotkey[] | undefined {
		return (
			this.manager?.getDefaultHotkeys(commandId) ??
			this.fallbackDefaults.get(commandId)
		);
	}

	private start(commandId: string): void {
		this.stop();
		this.customizing = commandId;
		this.app.keymap.pushScope(this.scope);
		this.onChange();
	}

	/** Same rules as Obsidian's Hotkeys page. */
	private async delete(
		commandId: string,
		hotkey: Hotkey,
		custom: Hotkey[] | undefined,
		defaults: Hotkey[] | undefined,
	): Promise<void> {
		const manager = this.manager;
		if (!manager) return;
		const text = formatHotkey(hotkey);
		const remaining = (custom ?? defaults ?? []).filter(
			(h) => formatHotkey(h) !== text,
		);
		if (custom !== undefined && remaining.length === 0 && defaults === undefined) {
			manager.removeHotkeys(commandId);
		} else {
			manager.setHotkeys(commandId, remaining);
		}
		await manager.save();
		this.onChange();
	}
}

/** A command's hotkeys: the user's if they changed them, else its defaults. */
export function commandHotkeys(app: App, commandId: string): Hotkey[] {
	const manager = findHotkeyManager(app);
	return manager?.getHotkeys(commandId) ?? manager?.getDefaultHotkeys(commandId) ?? [];
}

function findHotkeyManager(app: App): HotkeyManager | null {
	const manager = (app as App & { hotkeyManager?: Partial<HotkeyManager> })
		.hotkeyManager;
	if (
		manager?.getHotkeys &&
		manager.getDefaultHotkeys &&
		manager.setHotkeys &&
		manager.removeHotkeys &&
		manager.save
	) {
		return manager as HotkeyManager;
	}
	return null;
}
