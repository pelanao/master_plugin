import type { FeatureModuleClass } from './feature-module';
import { FetchLinkTitleModule } from './fetch-link-title';

/**
 * Every feature module the plugin knows about.
 * Add a module here to make it show up in the settings tab.
 */
export const MODULES: FeatureModuleClass[] = [FetchLinkTitleModule];
