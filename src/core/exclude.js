const picomatch = require('picomatch');

/**
 * Compile once per scan. Paths are relative to the workspace, never absolute.
 * A matched directory is pruned before readdir, also for patterns ending in a globstar.
 * @param {Record<string, boolean>} settings
 */
function compileExcludes(settings) {
    const patterns = Object.entries(settings || {})
        .filter(([, enabled]) => enabled === true)
        .map(([pattern]) => pattern.trim().replace(/\\/g, '/').replace(/^(?:\.\/|\/)/, '').replace(/\/+$/, ''))
        .filter(Boolean).sort();
    const match = picomatch(patterns, {
        dot: true, nocase: process.platform === 'win32', nonegate: true, noext: true,
        windows: false, posixSlashes: true
    });
    return {
        signature: JSON.stringify(patterns),
        /** @param {string} relativePath @param {boolean} directory */
        matches(relativePath, directory) {
            if (!patterns.length) return false;
            const path = relativePath.replace(/\\/g, '/');
            return match(path) || (directory && match(path + '/'));
        }
    };
}

module.exports = { compileExcludes };
