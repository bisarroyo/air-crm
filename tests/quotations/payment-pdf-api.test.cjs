/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS API harness. */
require('./load.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')
const Module = require('node:module')
function setup({ session = { user: { id: 'staff' } }, allowed = true, plan = { id: 17, totalCents: 10000, currency: 'EUR' }, company = {}, fail = false } = {}) {
    let reads = 0
    const calls = []
    const results = [[plan].filter(Boolean), [{ id: 1, amountCents: 1000 }], [{ name: 'Asesor asignado', email: 'asignado@example.com' }]]
    const db = { select: () => {
        reads++
        const result = results.shift()
        const chain = { then: (resolve, reject) => Promise.resolve(result).then(resolve, reject) }
        for (const name of ['from', 'where', 'orderBy', 'leftJoin', 'limit']) chain[name] = () => chain
        return chain
    } }
    const filename = path.resolve('app/api/customers/[id]/payments/pdf/route.ts')
    const loaded = new Module(filename, module)
    loaded.filename = filename; loaded.paths = module.paths
    loaded.require = specifier => {
        if (specifier === 'next/headers') return { headers: async () => new Headers() }
        if (specifier === '@/lib/auth') return { auth: { api: { getSession: async () => session } } }
        if (specifier === '@/lib/organization-access') return { canAccessLeads: async () => allowed }
        if (specifier === '@/db') return { db }
        if (specifier === '@/db/schema') return { customers: {}, customerPaymentPlans: {}, customerPayments: {} }
        if (specifier === '@/auth-schema') return { user: {} }
        if (specifier === '@/lib/cotizaciones/quotation') return { snapshotCompany: async () => company }
        if (specifier === '@/lib/payment-pdf') return { buildPaymentPdf: async input => { calls.push(input); if (fail) throw new Error('private database details'); return Buffer.from('%PDF-test') } }
        return require(specifier)
    }
    loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, filename)
    return { GET: loaded.exports.GET, calls, reads: () => reads }
}
const request = new Request('http://localhost/api/customers/42/payments/pdf')
const context = { params: Promise.resolve({ id: '42' }) }
test('PDF requires authentication and customer access before reading financial data', async () => {
    for (const [fixture, status] of [[{ session: null }, 401], [{ allowed: false }, 404]]) {
        const app = setup(fixture)
        assert.equal((await app.GET(request, context)).status, status)
        assert.equal(app.reads(), 0)
        assert.equal(app.calls.length, 0)
    }
})
test('PDF download uses company/advisor contacts and private attachment headers', async () => {
    const app = setup({ company: { companyName: 'Empresa', advisorName: 'Asesor configurado', advisorEmail: 'asesor@example.com', advisorPhone: '+506 8700 0000' } })
    const response = await app.GET(request, context)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Content-Type'), 'application/pdf')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.match(response.headers.get('Content-Disposition'), /attachment; filename="Plan-de-pagos-17.pdf"/)
    assert.equal(await response.text(), '%PDF-test')
    assert.deepEqual(app.calls[0].advisor, { name: 'Asesor configurado', email: 'asesor@example.com', phone: '+506 8700 0000' })
    assert.equal(app.calls[0].client, undefined)
})
test('assigned advisor is a fallback, and missing plans or generation errors return useful JSON', async () => {
    const app = setup()
    assert.equal((await app.GET(request, context)).status, 200)
    assert.deepEqual(app.calls[0].advisor, { name: 'Asesor asignado', email: 'asignado@example.com', phone: null })
    const missing = setup({ plan: null })
    assert.equal((await missing.GET(request, context)).status, 404)
    assert.equal(missing.calls.length, 0)
    const failed = setup({ fail: true })
    const response = await failed.GET(request, context)
    assert.equal(response.status, 500)
    assert.ok(!(await response.text()).includes('private database details'))
})
