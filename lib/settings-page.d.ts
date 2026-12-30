import * as React from 'react';
import { type SettingsForm, type TokenOptimizerSettings } from './settings.js';
export interface SettingsPageProps {
    readonly view: 'summary' | 'page';
    readonly form: SettingsForm<TokenOptimizerSettings>;
}
/**
 * The Token Optimizer page's configuration form. DSH supplies the settings
 * transport; this component only edits the compaction switch and its trigger
 * threshold, staging both until Save.
 */
export declare function SettingsPage(props: SettingsPageProps): React.ReactElement;
//# sourceMappingURL=settings-page.d.ts.map