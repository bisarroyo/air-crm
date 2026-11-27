/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

// Exercise the page's actual pure helpers without loading the page's client dependencies.
const filename = path.resolve('app/customers/[id]/page.tsx')
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const names = new Set(['FIELD_LABELS', 'travelTimeLabels', 'formatHistoryDate', 'resolveValue', 'formatChanges'])
const printer = ts.createPrinter()
const helpers = source.statements.filter(statement =>
    ts.isFunctionDeclaration(statement) ? names.has(statement.name?.text) :
        ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => names.has(declaration.name.getText(source)))
).map(statement => printer.printNode(ts.EmitHint.Unspecified, statement, source)).join('\n')
const javascript = ts.transpileModule(`${helpers}\nmodule.exports = { resolveValue, formatChanges }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText
const context = { module: { exports: {} } }
vm.runInNewContext(javascript, context)
const { resolveValue, formatChanges } = context.module.exports
const format = (key, value) => resolveValue(key, value, [], [], [], {})

test('status change aliases show a human label and full Spanish dates in update history', () => {
    for (const key of ['statusChangedAt', 'status_changed_at']) {
        const entries = formatChanges(JSON.stringify({ [key]: { from: null, to: '2026-11-10T18:30:00.000Z' } }), [], [], [], {})
        assert.equal(entries[0].label, 'Fecha de cambio de estado')
        assert.equal(entries[0].value, 'Ninguno → 10 de noviembre de 2026')
    }
})
test('date-only values keep their calendar date while timestamps use Costa Rica time', () => {
    assert.equal(format('statusChangedAt', '2026-11-10'), '10 de noviembre de 2026')
    assert.equal(format('statusChangedAt', '2026-11-10T02:00:00.000Z'), '9 de noviembre de 2026')
    assert.equal(format('statusChangedAt', '2026-11-10T06:00:00.000Z'), '10 de noviembre de 2026')
    const timestamp = Date.parse('2026-11-10T18:30:00Z')
    for (const value of [timestamp, timestamp / 1000, String(timestamp), String(timestamp / 1000)]) {
        assert.equal(format('status_changed_at', value), '10 de noviembre de 2026')
    }
})
test('nulls, invalid timestamps and unrelated history values remain readable', () => {
    assert.equal(format('statusChangedAt', null), 'Ninguno')
    assert.equal(format('statusChangedAt', ''), 'Ninguno')
    assert.equal(format('statusChangedAt', 'fecha inválida'), 'fecha inválida')
    assert.equal(format('name', 'Ana'), 'Ana')
    assert.equal(resolveValue('statusId', 2, [{ id: 2, name: 'Aprobado' }], [], [], {}), 'Aprobado')
})
