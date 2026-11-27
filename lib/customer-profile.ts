import { z } from 'zod'

const optionalText = (label: string) => z.string()
    .trim()
    .max(250, `${label}: máximo 250 caracteres`)
    .nullable()
    .optional()
    .transform((value) => value === undefined ? undefined : value || null)

export const customerProfileSchema = z.object({
    city: optionalText('Ciudad'),
    budget: optionalText('Presupuesto'),
    educationLevel: optionalText('Nivel educativo')
})
