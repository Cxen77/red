import pkg from "../../package.json";

/** The release this API runs, for /health and the startup log (bug reports ask for it). */
export const VERSION: string = pkg.version;
