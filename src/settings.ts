export interface ModuleState {
	enabled: boolean;
	settings: Record<string, unknown>;
}

export interface MasterSettings {
	/**
	 * Master switch. When off, every module is paused, but each keeps its
	 * own on/off choice for when the switch is turned back on.
	 */
	enabled: boolean;
	/** Saved state per module, keyed by module ID. */
	modules: Record<string, ModuleState>;
}

export const DEFAULT_SETTINGS: MasterSettings = {
	enabled: true,
	modules: {},
};

/** Icon for the ribbon button and the settings sidebar. */
export const PLUGIN_ICON = 'rat';
