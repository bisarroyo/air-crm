import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import {createRequire} from 'node:module'
import ts from 'typescript'
import {drizzle} from 'drizzle-orm/libsql'
import {database} from './fixture.mjs'

function loadInbound(client) {
    const cache = new Map()
    const db = drizzle(client)
    function load(file) {
        file = path.resolve(file)
        if (cache.has(file)) return cache.get(file).exports
        const loaded = {exports:{}}
        cache.set(file, loaded)
        const native = createRequire(file)
        const require = id => {
            if (id === '@/db') return {db}
            if (id === '@/lib/integrations/google-sheets') return {scheduleGoogleSheetsProcessing(){}}
            return id.startsWith('@/') ? load(id.slice(2)+'.ts') : native(id)
        }
        const code = ts.transpileModule(fs.readFileSync(file,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
        vm.runInThisContext(`(function(require,module,exports){${code}\n})`, {filename:file})(require,loaded,loaded.exports)
        return loaded.exports
    }
    return {inbound:load('lib/integrations/google-sheets-inbound.ts'),route:load('app/api/webhooks/google-sheets/route.ts')}
}
const lead = (overrides={}) => ({eventId:crypto.randomUUID(),lead_status:'CREATED',correo_electrónico:'Lead@Example.com',nombre_completo:' Nombre Completo ',número_de_teléfono:'p:+506 8888-7777',ciudad:'San José',nivel_de_formación:'Universitaria',...overrides})
async function setup(t) {
    const client = await database(t)
    const loaded = loadInbound(client)
    const assignee = loaded.inbound.SHEETS_ASSIGNEE
    await client.execute({sql:'INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES (?, ?, ?, 1, 0, 0)',args:[assignee,'Advisor','advisor@example.test']})
    await client.execute({sql:"INSERT INTO member(id,organization_id,user_id,role,created_at) VALUES ('ma','a',?,'member',0)",args:[assignee]})
    await client.executeMultiple("UPDATE priority SET priority='Baja' WHERE id=1; INSERT INTO priority(id,priority) VALUES (3,'Recontactado')")
    await client.execute("INSERT INTO referrals(id,code,user_id,name) VALUES (7,'PUBLICIDAD','u','Publicidad')")
    return {client,...loaded}
}
const getCustomer = async client => (await client.execute('SELECT * FROM customers ORDER BY id')).rows

test('new customer gets fixed values, organization and normalized profile; retry preserves later changes',async t=>{
    const {client,inbound} = await setup(t)
    const payload = lead()
    const first = await inbound.receiveSheetsLead('a',payload)
    assert.equal(first.action,'created')
    const [customer] = await getCustomer(client)
    assert.equal(customer.organization_id,'a')
    assert.equal(customer.name,'Nombre Completo')
    assert.equal(customer.email,'lead@example.com')
    assert.equal(customer.phone,'88887777')
    assert.equal(customer.city,'San José')
    assert.equal(customer.education_level,'Universitaria')
    assert.equal(customer.travel_time,'0')
    assert.equal(customer.country,'Costa Rica')
    assert.equal(customer.status_id,1)
    assert.equal(customer.priority_id,1)
    assert.equal(customer.referral_id,7)
    assert.equal(customer.assigned_to,inbound.SHEETS_ASSIGNEE)
    await client.executeMultiple("INSERT INTO status(id,status) VALUES (2,'En proceso'); UPDATE customers SET status_id=2, priority_id=3")
    const retry = await inbound.receiveSheetsLead('a',payload)
    assert.equal(retry.duplicate,true)
    assert.equal(retry.action,'created')
    assert.equal((await getCustomer(client))[0].status_id,2)
    assert.equal((await client.execute('SELECT * FROM logs')).rows.length,1)
    await assert.rejects(inbound.receiveSheetsLead('a',{...payload,ciudad:'Cartago'}),e=>e.statusCode===409)
})
test('a new event recontacts by formatted phone or case-insensitive email, isolated by organization',async t=>{
    const {client,inbound} = await setup(t)
    await client.execute("INSERT INTO customers(organization_id,name,email,phone,travel_time,assigned_to) VALUES ('b','Other org','lead@example.com','88887777','0','u')")
    await inbound.receiveSheetsLead('a',lead())
    await client.execute("UPDATE customers SET phone='00506 8888-7777', assigned_to='u' WHERE organization_id='a'")
    const result = await inbound.receiveSheetsLead('a',lead({correo_electrónico:'other@example.com'}))
    assert.equal(result.action,'recontacted')
    let rows = await getCustomer(client)
    assert.equal(rows.length,2)
    assert.equal(rows[0].name,'Other org')
    assert.equal(rows[1].priority_id,3)
    assert.equal(rows[1].assigned_to,inbound.SHEETS_ASSIGNEE)
    await inbound.receiveSheetsLead('a',lead({correo_electrónico:' OTHER@example.COM ',número_de_teléfono:'88889999'}))
    rows = await getCustomer(client)
    assert.equal(rows.length,2)
    assert.equal(rows[1].phone,'88889999')
})
test('conflicting identities, invalid values and missing configuration do not mutate customers',async t=>{
    const {client,inbound} = await setup(t)
    for(const override of [{lead_status:'CONTACTED'},{correo_electrónico:'bad'},{número_de_teléfono:'hello12345678'},{ciudad:''},{nivel_de_formación:''},{eventId:'x'}]) {
        await assert.rejects(inbound.receiveSheetsLead('a',lead(override)),e=>e.statusCode===400)
    }
    assert.equal((await getCustomer(client)).length,0)
    await inbound.receiveSheetsLead('a',lead())
    await inbound.receiveSheetsLead('a',lead({correo_electrónico:'second@example.com',número_de_teléfono:'88889999'}))
    await assert.rejects(inbound.receiveSheetsLead('a',lead({número_de_teléfono:'88889999'})),e=>e.statusCode===409)
    assert.equal((await client.execute('SELECT * FROM google_sheets_inbound_receipts')).rows.length,2)
    await client.execute('UPDATE priority SET is_active=0 WHERE id=3')
    await assert.rejects(inbound.receiveSheetsLead('a',lead()),e=>e.statusCode===503)
    assert.equal((await getCustomer(client)).length,2)
})
test('receipt survives deletion and failures roll back the customer and audit log',async t=>{
    const {client,inbound} = await setup(t)
    const payload = lead()
    await inbound.receiveSheetsLead('a',payload)
    await client.execute('PRAGMA foreign_keys=ON')
    await client.execute('DELETE FROM customers')
    assert.equal((await inbound.receiveSheetsLead('a',payload)).duplicate,true)
    assert.equal((await getCustomer(client)).length,0)
    await client.execute("CREATE TRIGGER fail_receipt BEFORE INSERT ON google_sheets_inbound_receipts BEGIN SELECT RAISE(ABORT, 'test failure'); END")
    await assert.rejects(inbound.receiveSheetsLead('a',lead()))
    assert.equal((await getCustomer(client)).length,0)
    assert.equal((await client.execute('SELECT * FROM logs')).rows.length,0)
})
test('HTTP rejects unauthenticated, invalid JSON/type, large payloads; confirms successful receipt',async t=>{
    const {route} = await setup(t)
    const keys=['GOOGLE_SHEETS_INBOUND_SECRET','GOOGLE_SHEETS_INBOUND_ORGANIZATION_ID']
    const previous=keys.map(k=>process.env[k])
    t.after(()=>keys.forEach((k,i)=>{if(previous[i]===undefined)delete process.env[k];else process.env[k]=previous[i]}))
    process.env.GOOGLE_SHEETS_INBOUND_SECRET='a'.repeat(64)
    process.env.GOOGLE_SHEETS_INBOUND_ORGANIZATION_ID='a'
    const request = (body,headers={}) => new Request('https://crm.test/api/webhooks/google-sheets',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+'a'.repeat(64),...headers},body:typeof body==='string'?body:JSON.stringify(body)})
    assert.equal((await route.POST(request(lead(),{authorization:'Bearer bad'}))).status,401)
    assert.equal((await route.POST(request(lead(),{'content-type':'text/plain'}))).status,415)
    assert.equal((await route.POST(request('{'))).status,400)
    assert.equal((await route.POST(request(' '.repeat(16_385)))).status,413)
    const payload=lead()
    const result=await route.POST(request(payload))
    assert.equal(result.status,200)
    assert.equal((await result.json()).eventId,payload.eventId)
    delete process.env.GOOGLE_SHEETS_INBOUND_SECRET
    assert.equal((await route.POST(request(lead()))).status,503)
})
