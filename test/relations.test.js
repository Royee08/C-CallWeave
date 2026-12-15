const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { compileExcludes } = require('../src/core/exclude');

// Only the VS Code boundary is stubbed: parse real demo files and query
// the same in-memory snapshot that the extension uses after loading JSON.
for (const id of ['../src/frame/channel', '../src/frame/message', '../src/core/project']) {
    require.cache[require.resolve(id)] = { loaded: true, exports: { print() {} } };
}
const { ParserManager } = require('../src/core/parser');
const { DatabaseManager } = require('../src/core/database');

async function loadDemo() {
    const db = new DatabaseManager();
    const parser = new ParserManager();
    const definitions = {}, calls = {};
    for (const filePath of ['main.c', 'diamond.c', 'routes.c', 'cases.c']) {
        const parsed = await parser.parseFile(path.join(__dirname, '..', 'demo-c', 'src', filePath));
        for (const {name, lineNumber} of parsed.functionDefinitions) {
            (definitions[name] ??= []).push({filePath, lineNumber});
        }
        for (const {caller, callee, lineNumber} of parsed.functionCalls) {
            (calls[callee] ??= {calledBy: []}).calledBy.push({caller, filePath, lineNumber});
        }
    }
    db.cache.functionDefinitions = definitions;
    db.cache.functionCalls = calls;
    db.cacheTimestamp = Date.now();
    return db;
}

test('both directions retain every edge of the diamond', async () => {
    const db = await loadDemo();
    const names = async (symbol, mode) => (await db.relations(symbol, mode)).sites.map(s => s.name);
    assert.deepEqual(await names('a', 'callers'), ['b', 'c']);
    assert.deepEqual(await names('d', 'callees'), ['b', 'c']);
    for (const symbol of ['b', 'c']) {
        assert.deepEqual(await names(symbol, 'callers'), ['d']);
        assert.deepEqual(await names(symbol, 'callees'), ['a']);
    }
    assert.deepEqual(await names('a', 'callees'), []);
    assert.deepEqual(await names('run_cycle', 'callees'), ['read_sensor', 'validate_temperature', 'notify']);
    assert.equal((await db.relations('d', 'callers')).sites[0].filePath, 'main.c');
});

test('both queries retain repeated call sites for source navigation', async () => {
    const db = await loadDemo();
    for (const result of [await db.relations('pulse', 'callers'), await db.relations('repeated_call', 'callees')]) {
        assert.deepEqual(result.sites.map(s => s.lineNumber), [7, 8]);
    }
});

test('exclude rules apply to nested directories, not similarly named files', () => {
    const {matches} = compileExcludes({'**/build': true, 'third_party/**': true, 'src/**': false});
    assert.ok(matches('modules/sensor/build', true));
    assert.ok(matches('third_party', true));
    assert.ok(!matches('src/build.c', false));
    assert.ok(!matches('src', true));
});
