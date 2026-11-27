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
const { customerProfileSchema } = require('../../lib/customer-profile.ts')

test('optional profile fields normalize blanks, preserve omissions and reject invalid values', () => {
    assert.deepEqual(customerProfileSchema.parse({}), {})
    assert.deepEqual(customerProfileSchema.parse({ city: ' San José ', budget: '', educationLevel: null }), {
        city: 'San José', budget: null, educationLevel: null
    })
    for (const value of [123, {}, 'x'.repeat(251)]) {
        assert.equal(customerProfileSchema.safeParse({ city: value }).success, false)
    }
})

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
                enqueueLeadSync: async () => false, getOrganizationId: async () => 'org', scheduleGoogleSheetsProcessing: () => {}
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
        CREATE TABLE tags (id INTEGER PRIMARY KEY, tag TEXT, color TEXT, is_active INTEGER);
    `)
    await client.executeMultiple(fs.readFileSync('drizzle/0029_customer_profile_fields.sql', 'utf8').replaceAll('--> statement-breakpoint', '\n'))
    return { client, collection: load('app/api/customers/route.ts'), detail: load('app/api/customers/[id]/route.ts') }
}
const request = (method, body) => new Request('http://localhost/api/customers', {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
})
const basic = { name: 'Ana', phone: '88888888', email: 'ana@example.com', travelTime: '3-6' }

test('profile persists through create, list, detail and partial classification updates; clearing is logged', async () => {
    const { client, collection, detail } = await setup()
    try {
        const response = await collection.POST(request('POST', { ...basic, city: ' San José ', budget: '5.000 USD', educationLevel: 'Universitario' }))
        assert.equal(response.status, 201)
        const customer = await response.json()
        assert.equal(customer.city, 'San José')
        const context = { params: Promise.resolve({ id: String(customer.id) }) }
        const get = await detail.GET(new Request('http://localhost'), context)
        assert.equal((await get.json()).educationLevel, 'Universitario')
        const list = await collection.GET(new Request('http://localhost/api/customers'))
        assert.equal((await list.json()).data[0].budget, '5.000 USD')
        const classified = await detail.PUT(request('PUT', { statusId: 2, priorityId: 3 }), context)
        const updated = await classified.json()
        assert.equal(updated.city, 'San José')
        assert.equal(updated.statusId, 2)
        assert.equal(updated.priorityId, 3)
        assert.ok(updated.statusChangedAt)
        const cleared = await detail.PUT(request('PUT', { city: '', budget: null }), context)
        const profile = await cleared.json()
        assert.equal(profile.city, null)
        assert.equal(profile.budget, null)
        assert.equal(profile.educationLevel, 'Universitario')
        const logs = (await client.execute("SELECT changes FROM logs WHERE action = 'updated' ORDER BY id DESC LIMIT 1")).rows
        assert.deepEqual(JSON.parse(logs[0].changes).city, { from: 'San José', to: null })
        const invalid = await detail.PUT(request('PUT', { city: {} }), context)
        assert.equal(invalid.status, 400)
    } finally { client.close() }
})

test('existing clients can still be created without optional profile fields', async () => {
    const { client, collection } = await setup()
    try {
        const response = await collection.POST(request('POST', basic))
        assert.equal(response.status, 201)
        const customer = await response.json()
        for (const field of ['city', 'budget', 'educationLevel']) assert.equal(customer[field], null)
    } finally { client.close() }
})
