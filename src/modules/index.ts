import { PropertiesButtonModule } from './properties-button';
import { CommandsModule } from './commands';
import type { FeatureModuleClass } from './feature-module';
import { FetchLinkTitleModule } from './fetch-link-title';
import { LatexModule } from './latex';
import { MacromoleculeViewerModule } from './macromolecule-viewer';
import { TrimWhitespaceModule } from './trim-whitespace';

/**
 * Every feature module the plugin knows about.
 * Add a module here to make it show up in the settings tab.
 */
export const MODULES: FeatureModuleClass[] = [
	FetchLinkTitleModule,
	TrimWhitespaceModule,
	MacromoleculeViewerModule,
	CommandsModule,
	LatexModule,
	PropertiesButtonModule,
];
