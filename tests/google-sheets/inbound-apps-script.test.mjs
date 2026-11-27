import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

function harness() {
    const props = new Map([['SPREADSHEET_ID','doc'],['CRM_WEBHOOK_URL','https://crm.test/api/webhooks/google-sheets'],['CRM_WEBHOOK_SECRET','secret']])
    const headers=['correo_electrónico','nombre_completo','número_de_teléfono','ciudad','nivel_de_formación','lead_status']
    const notes=new Map()
    function makeSheet(id, rows=[]) {
        const values=[headers.slice(),...rows]
        return {id,values,getSheetId:()=>id,getName:()=>String(id),getLastRow:()=>values.length,getLastColumn:()=>Math.max(...values.map(r=>r.length)),getMaxColumns:()=>30,
            getRange(row,column,height=1,width=1) {
                return { getDisplayValues:()=>Array.from({length:height},(_,r)=>Array.from({length:width},(_,c)=>String(values[row-1+r]?.[column-1+c]??''))),
                    setValue(value){ values[row-1]??=[]; values[row-1][column-1]=value; return this },
                    setNote(value){notes.set(row,value);return this},clearNote(){notes.delete(row);return this} }
            }
        }
    }
    const first=makeSheet(500,[['test@example.com','Test','88887777','San José','Universitaria','CREATED'],['other@example.com','Other','88889999','Heredia','Secundaria','CONTACTED']])
    const sheets=[first]
    let active=first
    const document={getId:()=>'doc',getSheets:()=>sheets,getActiveSheet:()=>active}
    const calls=[]
    let respond=payload=>({code:200,body:{ok:true,eventId:payload.eventId}})
    const triggers=[]
    let held=false
    const context=vm.createContext({console:{log(){},error(){}},Date,JSON,
        PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key)||null,setProperty:(key,value)=>props.set(key,value)})},
        SpreadsheetApp:{openById:()=>document,getActiveSpreadsheet:()=>document,flush(){}},
        LockService:{getScriptLock:()=>({tryLock:()=>!held,releaseLock(){}})},
        Utilities:{getUuid:()=>crypto.randomUUID()},
        ScriptApp:{getProjectTriggers:()=>triggers.slice(),deleteTrigger:t=>triggers.splice(triggers.indexOf(t),1),newTrigger(name){const trigger={name,getHandlerFunction:()=>name,timeBased(){return this},everyMinutes(minutes){this.minutes=minutes;return this},forSpreadsheet(){return this},onChange(){this.change=true;return this},create(){triggers.push(this);return this}};return trigger}},
        UrlFetchApp:{fetch(url,options){const payload=JSON.parse(options.payload);calls.push({url,options,payload});const result=respond(payload);return {getResponseCode:()=>result.code,getContentText:()=>typeof result.body==='string'?result.body:JSON.stringify(result.body)}}}
    })
    vm.runInContext(fs.readFileSync('docs/google-sheets/import-leads-apps-script.js','utf8'),context)
    context.usarHojaActivaComoUltima()
    return {context,props,sheets,first,notes,calls,triggers,makeSheet,setActive:s=>active=s,setResponse:f=>respond=f,setHeld:v=>held=v}
}
test('sender only sends CREATED, persists UUID, confirms CONTACTED and installs one 15-minute timer',()=>{
    const h=harness()
    h.context.enviarLeadsCRM()
    assert.equal(h.calls.length,1)
    assert.equal(h.first.values[1][5],'CONTACTED')
    assert.equal(h.first.values[0][6],'__crm_event_id')
    assert.equal(h.calls[0].payload.eventId,h.first.values[1][6])
    assert.equal(h.calls[0].options.headers.Authorization,'Bearer secret')
    h.context.enviarLeadsCRM()
    assert.equal(h.calls.length,1)
    h.context.instalarImportacionCRM()
    h.context.instalarImportacionCRM()
    assert.equal(h.triggers.length,2)
    assert.equal(h.triggers.find(t=>t.name==='enviarLeadsCRM').minutes,15)
})
test('HTTP failure and malformed or mismatched confirmations preserve CREATED and reuse UUID',()=>{
    const h=harness()
    for(const response of [{code:400,body:{error:'Invalid email'}},{code:200,body:'HTML'},{code:200,body:{ok:true,eventId:'wrong'}}]) {
        h.setResponse(()=>response)
        h.context.enviarLeadsCRM()
        assert.equal(h.first.values[1][5],'CREATED')
        assert.ok(h.notes.get(2))
    }
    assert.equal(new Set(h.calls.map(c=>c.payload.eventId)).size,1)
    h.setResponse(p=>({code:200,body:{ok:true,eventId:p.eventId}}))
    h.context.enviarLeadsCRM()
    assert.equal(h.first.values[1][5],'CONTACTED')
    assert.equal(h.notes.has(2),false)
})
test('new tab remains selected across moves; ambiguous new tabs require explicit selection',()=>{
    const h=harness()
    const next=h.makeSheet(2)
    h.sheets.unshift(next)
    h.context.registrarNuevaHojaCRM()
    assert.equal(h.props.get('CRM_LATEST_SHEET_ID'),'2')
    h.sheets.reverse()
    h.context.registrarNuevaHojaCRM()
    assert.equal(h.props.get('CRM_LATEST_SHEET_ID'),'2')
    h.sheets.push(h.makeSheet(3),h.makeSheet(4))
    assert.throws(()=>h.context.enviarLeadsCRM(),/varias pestañas nuevas/)
    h.setActive(h.sheets.at(-1))
    h.context.usarHojaActivaComoUltima()
    assert.equal(h.props.get('CRM_LATEST_SHEET_ID'),'4')
})
test('missing headers fail before sending; a held lock prevents overlapping sends',()=>{
    const h=harness()
    h.setHeld(true)
    h.context.enviarLeadsCRM()
    assert.equal(h.calls.length,0)
    h.setHeld(false)
    h.first.values[0][0]='wrong'
    assert.throws(()=>h.context.enviarLeadsCRM(),/Falta el encabezado/)
    assert.equal(h.calls.length,0)
})
test('a sort during HTTP uses event ID to mark the original customer row',()=>{
    const h=harness()
    h.setResponse(payload=>{
        const row=h.first.values[1]
        h.first.values[1]=h.first.values[2]
        h.first.values[2]=row
        return {code:200,body:{ok:true,eventId:payload.eventId}}
    })
    h.context.enviarLeadsCRM()
    assert.equal(h.first.values[2][0],'test@example.com')
    assert.equal(h.first.values[2][5],'CONTACTED')
    assert.equal(h.calls.length,1)
})
