import { InboundError, receiveSheetsLead, validWebhookToken } from '@/lib/integrations/google-sheets-inbound'
import { scheduleGoogleSheetsProcessing } from '@/lib/integrations/google-sheets'

export const runtime = 'nodejs'
const MAX_BYTES = 16_384

export async function POST(request: Request) {
    const secret = process.env.GOOGLE_SHEETS_INBOUND_SECRET
    const organizationId = process.env.GOOGLE_SHEETS_INBOUND_ORGANIZATION_ID
    if (!secret || secret.length < 32 || !organizationId) {
        return Response.json({ ok: false, error: 'Webhook sin configurar.' }, { status: 503 })
    }
    if (!validWebhookToken(request.headers.get('authorization'), secret)) {
        return Response.json({ ok: false, error: 'No autorizado.' }, { status: 401 })
    }
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return Response.json({ ok: false, error: 'Se requiere application/json.' }, { status: 415 })
    }
    try {
        const reader = request.body?.getReader()
        if (!reader) throw new InboundError('Se requiere un cuerpo JSON.')
        const chunks: Uint8Array[] = []
        let size = 0
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            size += value.byteLength
            if (size > MAX_BYTES) {
                await reader.cancel()
                throw new InboundError('Cuerpo demasiado grande.', 413)
            }
            chunks.push(value)
        }
        let body: unknown
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
        catch { throw new InboundError('JSON inválido.') }
        const result = await receiveSheetsLead(organizationId, body)
        if (!result.duplicate) scheduleGoogleSheetsProcessing(organizationId)
        return Response.json(result)
    } catch (error) {
        if (error instanceof InboundError) return Response.json({ ok: false, error: error.message }, { status: error.statusCode })
        // Do not log the request, bearer token, or database errors containing PII.
        console.error('[google-sheets-inbound] No se pudo procesar el registro')
        return Response.json({ ok: false, error: 'No se pudo procesar; reintentar con el mismo eventId.' }, { status: 500 })
    }
}
