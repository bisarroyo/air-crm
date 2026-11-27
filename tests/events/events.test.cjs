/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test harness. */
require('../quotations/load.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')
const events = require('../../lib/events.ts')

function setup(group, existing = {}) {
    const state = { row: { id: 1, type: 'presencial', purpose: null, scheduledAt: null, ...existing }, writes: 0 }
    const db = {
        select: () => ({ from: () => ({ where: () => ({ limit: async () => [state.row] }) }) }),
        insert: () => ({ values: values => ({ returning: async () => {
            state.writes++; state.row = { ...state.row, ...values }; return [state.row]
        } }) }),
        update: () => ({ set: values => ({ where: () => ({ returning: async () => {
            state.writes++; state.row = { ...state.row, ...values }; return [state.row]
        } }) }) })
    }
    function load(relative) {
        const filename = path.resolve(relative)
        const loaded = new Module(filename, module)
        loaded.filename = filename; loaded.paths = module.paths
        loaded.require = specifier => {
            if (specifier === '@/db') return { db }
            if (specifier === '@/auth-schema') return { user: { id: 'id', name: 'name', email: 'email' } }
            if (specifier === '@/db/schema') return { customerEvents: { id: 'id' }, travelLeadEvents: { id: 'id' } }
            if (specifier === '@/lib/events') return events
            if (specifier === '@/lib/auth') return { auth: { api: { getSession: async () => ({ user: { id: 'advisor', role: 'admin' } }) } } }
            if (specifier === 'next/headers') return { headers: async () => new Headers() }
            return require(specifier)
        }
        loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
        }).outputText, filename)
        return loaded.exports
    }
    const base = group === 'customer' ? 'app/api/customers/[id]/events' : 'app/api/travel/leads/[id]/events'
    return { state, create: load(`${base}/route.ts`).POST, update: load(`${base}/[eventId]/route.ts`).PATCH }
}
const context = { params: Promise.resolve({ id: '2', eventId: '1' }) }
function request(method, body) {
    return new Request('http://localhost/events', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}
test('new schedules start at noon locally and keep local date near midnight', () => {
    for (const now of [new Date(2026,10,27,0,5), new Date(2026,10,27,23,55)]) {
        assert.deepEqual(events.eventSchedulingDefaults(undefined, now), { date: '2026-11-27', time: '12:00' })
    }
})
test('editing preserves scheduled local hour and unscheduled historical events', () => {
    const scheduled = new Date(2026,10,27,8,45)
    assert.deepEqual(events.eventSchedulingDefaults(scheduled.toISOString()), { date: '2026-11-27', time: '08:45' })
    assert.deepEqual(events.eventSchedulingDefaults(null), { date: '', time: '' })
})
for (const group of ['customer','travel']) {
    test(`${group}: creating defaults to video call/advisory while explicit purpose is saved`, async () => {
        const { create, state } = setup(group)
        assert.equal((await create(request('POST', {}), context)).status, 201)
        assert.equal(state.row.type, 'videollamada')
        assert.equal(state.row.purpose, 'asesoria')
        assert.equal((await create(request('POST', { type: 'presencial', purpose: 'segunda_llamada' }), context)).status, 201)
        assert.equal(state.row.type, 'presencial')
        assert.equal(state.row.purpose, 'segunda_llamada')
    })
    test(`${group}: partial status update preserves historical classification, type and schedule`, async () => {
        const { update, state } = setup(group)
        assert.equal((await update(request('PATCH', { status: 'attended' }), context)).status, 200)
        assert.equal(state.row.purpose, null)
        assert.equal(state.row.type, 'presencial')
        assert.equal(state.row.scheduledAt, null)
    })
    test(`${group}: canceling an event preserves its details and rejects unknown statuses`, async () => {
        const scheduledAt = '2026-11-27T18:00:00.000Z'
        const { update, state } = setup(group, { status: 'pending', purpose: 'asesoria', scheduledAt })
        const response = await update(request('PATCH', { status: 'canceled' }), context)
        assert.equal(response.status, 200)
        assert.equal((await response.json()).status, 'canceled')
        assert.equal(state.row.purpose, 'asesoria')
        assert.equal(state.row.type, 'presencial')
        assert.equal(state.row.scheduledAt, scheduledAt)
        assert.equal((await update(request('PATCH', { status: 'INVALID' }), context)).status, 400)
        assert.equal(state.writes, 1)
    })
    test(`${group}: purpose can change independently and invalid values never persist`, async () => {
        const { create, update, state } = setup(group, { purpose: 'seguimiento' })
        assert.equal((await update(request('PATCH', { purpose: 'revision_documentos' }), context)).status, 200)
        assert.equal(state.row.purpose, 'revision_documentos')
        assert.equal((await create(request('POST', { purpose: 'INVALID' }), context)).status, 400)
        assert.equal((await update(request('PATCH', { purpose: 'INVALID' }), context)).status, 400)
        assert.equal(state.writes, 1)
    })
}
