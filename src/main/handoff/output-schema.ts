import { z } from 'zod';
import type { HandoffJob } from './formats';

/** A schema the app holds, as the JSON Schema that goes into a request. */
export function toOutputSchema(schema: z.ZodType): HandoffJob['outputSchema'] {
  const converted = z.toJSONSchema(schema, { io: 'input' });
  delete converted.$schema;
  return converted as HandoffJob['outputSchema'];
}

/** Sets how many entries a list at the top of an output may have, when this one request asks for a number. */
export function limitList(schema: HandoffJob['outputSchema'], name: string, limits: { min?: number; max?: number }) {
  const list = (schema.properties as Record<string, { minItems?: number; maxItems?: number }>)[name];
  if (limits.min !== undefined) list.minItems = limits.min;
  if (limits.max !== undefined) list.maxItems = limits.max;
}
