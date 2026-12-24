import { z } from 'zod';

type Patched<T extends z.core.$ZodType> = z.ZodOptional<T extends z.ZodDefault<infer I> | z.ZodPrefault<infer I> ? I : T>;

/**
 * Schema für Teiländerungen (PATCH): alle Felder optional und ohne Vorgabewerte. Ein bloßes `.partial()` setzt in zod 4
 * für fehlende Felder die Vorgabe ein – eine Änderung nur am Namen würde dann z. B. die Beschreibung leeren.
 */
export function patchSchema<S extends z.core.$ZodShape>(schema: z.ZodObject<S>) {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => {
      const inner = field instanceof z.ZodDefault || field instanceof z.ZodPrefault ? field.unwrap() : field;
      return [key, z.optional(inner)];
    }),
  );
  return z.object(shape as { [K in keyof S]: Patched<S[K]> });
}
