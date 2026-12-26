/**
 * Aggregated CLI update and What's New handlers to keep main.ts fan-out low.
 */
export { executeCheckUpdateCommand, executeWhatsNewCommand } from './whats-new-command.ts';
export { PACKAGE_NAME, PACKAGE_VERSION, REPO_URL, getBuildAgeHint } from './update-notice.ts';
