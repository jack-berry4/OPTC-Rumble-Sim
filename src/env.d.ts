/** The data/<version>/ folder of this build's unit data (vite.config.ts, from public/data/version.json). */
declare const __DATA_VERSION__: string;
/** When each data source was last updated (YYYY-MM-DD), for the footer (vite.config.ts). */
declare const __DATA_DATES__: { units?: string; game?: string; sheet?: string; meta?: string };
/** The site version (package.json) and the day it was built (YYYY-MM-DD), for the footer (vite.config.ts). */
declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;
/** This build's id (vite.config.ts), the same as its build.json: an open tab checks it for a newer deploy. */
declare const __BUILD_ID__: string;
