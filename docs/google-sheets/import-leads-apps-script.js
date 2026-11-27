/** Pegar completo en Código.gs del documento de origen.
 * Propiedades: CRM_WEBHOOK_URL, CRM_WEBHOOK_SECRET, SPREADSHEET_ID.
 * Seleccionar la última pestaña creada y ejecutar usarHojaActivaComoUltima();
 * después instalarImportacionCRM(). No publicar como aplicación web.
 */
var CRM_HEADERS = ['correo_electrónico', 'nombre_completo', 'número_de_teléfono', 'ciudad', 'nivel_de_formación', 'lead_status'];
var CRM_ID_HEADER = '__crm_event_id';

function crmDocumento_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Falta SPREADSHEET_ID en Propiedades del script.');
  return SpreadsheetApp.openById(id);
}
function crmConBloqueo_(callback) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try { return callback(); } finally { lock.releaseLock(); }
}
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Apps Script entry point.
function usarHojaActivaComoUltima() {
  crmConBloqueo_(function () {
    var document = SpreadsheetApp.getActiveSpreadsheet();
    var props = PropertiesService.getScriptProperties();
    if (!document || document.getId() !== props.getProperty('SPREADSHEET_ID')) {
      throw new Error('Abrí este script desde Extensiones → Apps Script del documento configurado.');
    }
    props.setProperty('CRM_LATEST_SHEET_ID', String(document.getActiveSheet().getSheetId()));
    props.setProperty('CRM_KNOWN_SHEETS', JSON.stringify(document.getSheets().map(function (sheet) { return String(sheet.getSheetId()); })));
  });
}
function crmUltimaHoja_(document) {
  var props = PropertiesService.getScriptProperties();
  var known = JSON.parse(props.getProperty('CRM_KNOWN_SHEETS') || '[]');
  var sheets = document.getSheets();
  var fresh = sheets.filter(function (sheet) { return known.indexOf(String(sheet.getSheetId())) === -1; });
  if (fresh.length > 1) throw new Error('Hay varias pestañas nuevas. Seleccioná la última creada y ejecutá usarHojaActivaComoUltima().');
  if (fresh.length === 1) props.setProperty('CRM_LATEST_SHEET_ID', String(fresh[0].getSheetId()));
  var latest = props.getProperty('CRM_LATEST_SHEET_ID');
  var selected = sheets.filter(function (sheet) { return String(sheet.getSheetId()) === latest; })[0];
  if (!selected) throw new Error('Seleccioná la última pestaña creada y ejecutá usarHojaActivaComoUltima().');
  props.setProperty('CRM_KNOWN_SHEETS', JSON.stringify(sheets.map(function (sheet) { return String(sheet.getSheetId()); })));
  return selected;
}
// Detects newly created tabs without assuming their position or numeric ID is a date.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Apps Script entry point.
function registrarNuevaHojaCRM() {
  crmConBloqueo_(function () { crmUltimaHoja_(crmDocumento_()); });
}
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Apps Script entry point.
function instalarImportacionCRM() {
  crmConBloqueo_(function () {
    var props = PropertiesService.getScriptProperties();
    if (!props.getProperty('CRM_WEBHOOK_URL') || !props.getProperty('CRM_WEBHOOK_SECRET')) throw new Error('Faltan CRM_WEBHOOK_URL o CRM_WEBHOOK_SECRET.');
    var document = crmDocumento_();
    crmUltimaHoja_(document);
    ScriptApp.getProjectTriggers().forEach(function (trigger) {
      if (['enviarLeadsCRM', 'registrarNuevaHojaCRM'].indexOf(trigger.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(trigger);
    });
    ScriptApp.newTrigger('enviarLeadsCRM').timeBased().everyMinutes(15).create();
    ScriptApp.newTrigger('registrarNuevaHojaCRM').forSpreadsheet(document).onChange().create();
    console.log('Importación instalada cada 15 minutos.');
  });
}
function crmPayload_(row, columns) {
  var payload = {};
  CRM_HEADERS.forEach(function (header) { payload[header] = String(row[columns[header]] || '').trim(); });
  payload.eventId = String(row[columns[CRM_ID_HEADER]] || '').trim();
  return payload;
}
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Apps Script entry point.
function enviarLeadsCRM() {
  crmConBloqueo_(function () {
    var started = Date.now();
    var props = PropertiesService.getScriptProperties();
    var url = props.getProperty('CRM_WEBHOOK_URL');
    var secret = props.getProperty('CRM_WEBHOOK_SECRET');
    if (!url || !/^https:\/\//i.test(url) || !secret) throw new Error('Configurá una URL HTTPS y el secreto en las propiedades.');
    var sheet = crmUltimaHoja_(crmDocumento_());
    if (!sheet.getLastRow()) return;
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(function (value) { return value.trim(); });
    var columns = {};
    CRM_HEADERS.concat([CRM_ID_HEADER]).forEach(function (header) {
      var indexes = headers.reduce(function (out, value, i) { if (value === header) out.push(i); return out; }, []);
      if (indexes.length > 1) throw new Error('Encabezado duplicado: ' + header);
      if (!indexes.length && header !== CRM_ID_HEADER) throw new Error('Falta el encabezado: ' + header);
      columns[header] = indexes.length ? indexes[0] : headers.length;
    });
    if (headers.indexOf(CRM_ID_HEADER) === -1) {
      if (sheet.getMaxColumns() < headers.length + 1) sheet.insertColumnAfter(sheet.getMaxColumns());
      sheet.getRange(1, headers.length + 1).setValue(CRM_ID_HEADER);
    }
    if (sheet.getLastRow() < 2) return;
    var width = Math.max(headers.length, columns[CRM_ID_HEADER] + 1);
    var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getDisplayValues();
    var sent = 0;
    var failed = 0;
    for (var i = 0; i < rows.length && sent + failed < 100 && Date.now() - started < 240000; i++) {
      // Re-read before sending in case a previous response coincided with sorting.
      var rowNumber = i + 2;
      var current = sheet.getRange(rowNumber, 1, 1, width).getDisplayValues()[0];
      var payload = crmPayload_(current, columns);
      if (payload.lead_status !== 'CREATED') continue;
      if (!payload.eventId) {
        payload.eventId = Utilities.getUuid();
        sheet.getRange(rowNumber, columns[CRM_ID_HEADER] + 1).setValue(payload.eventId);
        SpreadsheetApp.flush(); // Persist BEFORE the request; retry uses the same UUID.
      }
      var statusCell = sheet.getRange(rowNumber, columns.lead_status + 1);
      var code = undefined;
      try {
        var response = UrlFetchApp.fetch(url, {
          method: 'post', contentType: 'application/json',
          headers: { Authorization: 'Bearer ' + secret },
          payload: JSON.stringify(payload), muteHttpExceptions: true, followRedirects: false
        });
        code = response.getResponseCode();
        var result;
        try { result = JSON.parse(response.getContentText()); }
        catch { throw new Error('Respuesta no JSON. Revisá URL, despliegue y protección de acceso.'); }
        if (code < 200 || code >= 300 || result.ok !== true || result.eventId !== payload.eventId) {
          throw new Error('HTTP ' + code + ': ' + (result.error || 'Confirmación inválida'));
        }
        // Locate by UUID after the request so a sort cannot mark a different lead.
        var ids = sheet.getRange(2, columns[CRM_ID_HEADER] + 1, sheet.getLastRow() - 1, 1).getDisplayValues();
        var found = [];
        ids.forEach(function (value, index) { if (value[0] === payload.eventId) found.push(index + 2); });
        if (found.length !== 1) throw new Error('El ID de fila falta o está duplicado. Revisá __crm_event_id.');
        var savedRow = found[0];
        var saved = crmPayload_(sheet.getRange(savedRow, 1, 1, width).getDisplayValues()[0], columns);
        statusCell = sheet.getRange(savedRow, columns.lead_status + 1);
        if (JSON.stringify(saved) !== JSON.stringify(payload)) throw new Error('La fila cambió durante el envío. El CRM ya confirmó los datos enviados; revisá antes de reenviar.');
        statusCell.setValue('CONTACTED').clearNote();
        SpreadsheetApp.flush();
        sent++;
      } catch (error) {
        failed++;
        statusCell.setNote(String(error.message).slice(0, 1000));
        console.error('Fila ' + rowNumber + ': ' + error.message);
        // Configuration or service failures affect all remaining rows.
        if (typeof code === 'number' && (code === 401 || code === 403 || code === 404 || code === 429 || code >= 500)) break;
      }
    }
    console.log('Confirmados: ' + sent + '; fallidos: ' + failed + '; pestaña: ' + sheet.getName());
  });
}
