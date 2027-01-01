import { z } from 'zod';

// By default zod tries out `new Function` as schemas are made. The page forbids that and would log an error.
// Import this before anything that makes a schema.
z.config({ jitless: true });
