/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
require('./load.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')

function setup(role, status = 'approved', concurrentApproval = false) {
    const state = { row: { id: 1, customerId: 2, advisorId: 'advisor', status }, writes: 0 }
    const db = {
        select: () => ({ from: () => ({ where: () => ({ limit: async () => [state.row] }) }) }),
        update: () => ({ set: patch => ({ where: () => ({ returning: async () => {
            if (concurrentApproval) return []
            state.writes++; state.row = { ...state.row, ...patch }; return [state.row]
        } }) }) }),
        delete: () => ({ where: () => ({ returning: async () => {
            if (concurrentApproval) return []
            state.writes++; return [{ id: 1 }]
        } }) })
    }
    const filename = path.resolve('app/api/customers/[id]/quotations/[quotationId]/route.ts')
    const loaded = new Module(filename, module)
    loaded.filename = filename; loaded.paths = module.paths
    loaded.require = specifier => {
        if (specifier === '@/db') return { db }
        if (specifier === '@/db/schema') return { quotations: { id: 'id', customerId: 'customerId', status: 'status' } }
        if (specifier === '@/lib/auth') return { auth: { api: { getSession: async () => ({ user: { id: 'advisor', role } }) } } }
        if (specifier === 'next/headers') return { headers: async () => new Headers() }
        if (specifier === '@/lib/cotizaciones/shared') return require('../../lib/cotizaciones/shared.ts')
        if (specifier === '@/lib/cotizaciones/quotation') return {
            canManageQuotation: (row, user) => user.role === 'admin' || row.advisorId === user.id,
            toSummary: row => row,
            updateQuotation: async () => { state.writes++; return { quotation: state.row } }
        }
        return require(specifier)
    }
    loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
    }).outputText, filename)
    return { routes: loaded.exports, state }
}
const params = { params: Promise.resolve({ id: '2', quotationId: '1' }) }
function request(method, status = 'draft') {
    return new Request('http://localhost/api/customers/2/quotations/1', {
        method, ...(method !== 'DELETE' ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) } : {})
    })
}
test('approved quotations reject edits, status changes and deletion for owners and administrators', async () => {
    for (const role of ['user', 'admin']) for (const method of ['PUT', 'PATCH', 'DELETE']) {
        const { routes, state } = setup(role)
        const result = await routes[method](request(method), params)
        assert.equal(result.status, 409, `${role} ${method}`)
        assert.match((await result.json()).error, /aprobada/)
        assert.equal(state.writes, 0)
    }
})
test('an advisor can approve a sent quotation and cannot reopen it', async () => {
    const { routes, state } = setup('user', 'sent')
    assert.equal((await routes.PATCH(request('PATCH', 'approved'), params)).status, 200)
    assert.equal(state.row.status, 'approved')
    assert.equal((await routes.PATCH(request('PATCH', 'draft'), params)).status, 409)
    assert.equal(state.writes, 1)
})
test('concurrent approval returns a conflict for status change and deletion', async () => {
    for (const method of ['PATCH', 'DELETE']) {
        const { routes, state } = setup('admin', 'draft', true)
        assert.equal((await routes[method](request(method), params)).status, 409)
        assert.equal(state.writes, 0)
    }
})
