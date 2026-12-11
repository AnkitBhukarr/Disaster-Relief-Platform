import { badRequest } from '../utils/http.js';

// Validates and replaces req.body / req.query / req.params with the parsed (stripped) values.
export function validate(schemas) {
  return (req, _res, next) => {
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) {
        const details = result.error.issues.map((i) => ({ path: [part, ...i.path].join('.'), message: i.message }));
        return next(badRequest('Validation failed', details));
      }
      // Express 5 exposes req.query as a getter, so store parsed values separately.
      req.valid = { ...(req.valid || {}), [part]: result.data };
    }
    next();
  };
}
