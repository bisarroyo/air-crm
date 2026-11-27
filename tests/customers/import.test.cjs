/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
require('../quotations/load.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')
const { createClient } = require('@libsql/client')
const { drizzle } = require('drizzle-orm/libsql')

async function setup() {
    const client = createClient({ url: ':memory:' })
    const db = drizzle(client)
    const session = { user: { id: 'staff', role: 'admin' } }
    const cache = new Map()
    function load(filename) {
        filename = path.resolve(filename)
        if (cache.has(filename)) return cache.get(filename).exports
        const instance = new Module(filename, module)
        instance.filename = filename
        instance.paths = module.paths
        cache.set(filename, instance)
        instance.require = (id) => {
            if (id === 'next/server') return { NextResponse: { json: (body, options) => Response.json(body, options) } }
            if (id === 'next/headers') return { headers: async () => new Headers() }
            if (id === '@/lib/auth') return { auth: { api: { getSession: async () => session } } }
            if (id === '@/db') return { db }
            if (id === '@/lib/organization-access') return { organizationAccess: async () => 'org', canAccessLeads: async () => true }
            if (id === '@/lib/tags') return { resolveExistingTagIds: async () => [], getTagNamesByIds: async () => new Map() }
            if (id === '@/lib/integrations/google-sheets') return {
                enqueueLeadSync: async () => false, enqueueLeadSyncs: async () => false, getOrganizationId: async () => 'org', scheduleGoogleSheetsProcessing: () => {}
            }
            if (id.startsWith('@/')) return load(`${id.slice(2)}.ts`)
            return module.require(id)
        }
        instance._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
        }).outputText, filename)
        return instance.exports
    }
    await client.executeMultiple(`
        CREATE TABLE customers (id INTEGER PRIMARY KEY, organization_id TEXT, name TEXT NOT NULL,
            phone TEXT NOT NULL, email TEXT NOT NULL, travel_time TEXT NOT NULL, country TEXT,
            status_id INTEGER DEFAULT 1, priority_id INTEGER DEFAULT 1, referral_id INTEGER,
            assigned_to TEXT, created_at INTEGER DEFAULT (unixepoch()), updated_at INTEGER DEFAULT (unixepoch()), status_changed_at INTEGER);
        CREATE TABLE logs (id INTEGER PRIMARY KEY, customer_id INTEGER, action TEXT, changes TEXT, user_id TEXT, created_at INTEGER DEFAULT (unixepoch()));
        CREATE TABLE status (id INTEGER PRIMARY KEY, status TEXT, color TEXT, is_active INTEGER);
        CREATE TABLE priority (id INTEGER PRIMARY KEY, priority TEXT, color TEXT, is_active INTEGER);
        CREATE TABLE user (id TEXT PRIMARY KEY, name TEXT, email TEXT, image TEXT);
        CREATE TABLE customer_tags (customer_id INTEGER, tag_id INTEGER);
        CREATE TABLE referrals (id INTEGER PRIMARY KEY, code TEXT);
        CREATE TABLE tags (id INTEGER PRIMARY KEY, tag TEXT, color TEXT, is_active INTEGER);
        INSERT INTO status (id) VALUES (1);
        INSERT INTO priority (id) VALUES (1);
        INSERT INTO user (id) VALUES ('staff');
    `)
    await client.executeMultiple(fs.readFileSync('drizzle/0029_customer_profile_fields.sql', 'utf8').replaceAll('--> statement-breakpoint', '\n'))
    return { client, review: load('app/api/leads/import/review/route.ts'), importer: load('app/api/leads/import/route.ts'), helpers: load('lib/leads-import.ts') }
}

const request = (body) => new Request('http://localhost/api/leads/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
})
const basic = { name: 'Ana', phone: '88888888', email: 'ana@example.com', travelTime: '3-6' }

test('CSV template and Spanish headers include optional profile columns', async () => {
    const { client, helpers } = await setup()
    try {
        const Papa = require('papaparse')
        const csv = helpers.buildTemplateCsv().replace(/^\uFEFF/, '')
        const parsed = Papa.parse(csv, { header: true, comments: '#', skipEmptyLines: true })
        assert.equal(parsed.data[0].budget, '5000.00')
        assert.equal(parsed.data[0].city, 'San José')
        assert.equal(parsed.data[0].educationLevel, 'Universitario')
        for (const [header, key] of [['ciudad', 'city'], ['presupuesto', 'budget'], ['nivel educativo', 'educationLevel'], ['nivel_de_formación', 'educationLevel']]) {
            assert.equal(helpers.mapColumnKey(header), key)
            assert.ok(helpers.OPTIONAL_COLUMNS.includes(key))
            assert.ok(!helpers.REQUIRED_COLUMNS.includes(key))
        }
    } finally { client.close() }
})

test('review to import preserves profile fields, defaults and empty optional fields in storage', async () => {
    const { client, review, importer } = await setup()
    try {
        const reviewed = await review.POST(request({
            leads: [{ ...basic, city: ' Heredia ', budget: '1250.50' }, { ...basic, email: 'other@example.com' }],
            defaultCity: 'San José', defaultBudget: '0', defaultEducationLevel: 'Universitario'
        }))
        const result = await reviewed.json()
        assert.equal(result.summary.valid, 2)
        assert.equal(result.results[0].lead.city, 'Heredia')
        assert.equal(result.results[1].lead.budget, '0')
        const imported = await importer.POST(request({ leads: result.results.map(r => r.lead) }))
        assert.equal((await imported.json()).imported, 2)
        const rows = (await client.execute('SELECT city, budget, education_level FROM customers ORDER BY id')).rows
        assert.deepEqual({ ...rows[0] }, { city: 'Heredia', budget: '1250.50', education_level: 'Universitario' })
        assert.deepEqual({ ...rows[1] }, { city: 'San José', budget: '0', education_level: 'Universitario' })
        const legacy = await importer.POST(request({ leads: [{ ...basic, email: 'legacy@example.com' }] }))
        assert.equal((await legacy.json()).imported, 1)
        const blank = (await client.execute('SELECT city, budget, education_level FROM customers ORDER BY id DESC LIMIT 1')).rows[0]
        assert.deepEqual({ ...blank }, { city: null, budget: null, education_level: null })
    } finally { client.close() }
})

test('review and direct import reject nonnumeric USD budgets and overlong profile fields', async () => {
    const { client, review, importer } = await setup()
    try {
        const invalid = ['abc', '$500', '500 USD', '1,000', '-1', '1e3', 'Infinity', '10.123']
        const leads = invalid.map((budget, i) => ({ ...basic, email: `invalid${i}@example.com`, budget }))
        leads.push({ ...basic, city: 'x'.repeat(251) }, { ...basic, educationLevel: 'x'.repeat(251) })
        const checked = await (await review.POST(request({ leads }))).json()
        assert.equal(checked.summary.valid, 0)
        const imported = await (await importer.POST(request({ leads }))).json()
        assert.equal(imported.imported, 0)
        assert.equal((await client.execute('SELECT COUNT(*) AS count FROM customers')).rows[0].count, 0)
    } finally { client.close() }
})
