const { ValidationError } = require('../utils/errors');

/** Layer 3: Zod validation. Unknown keys are stripped, so forbidden fields cannot pass. */
function validate(schema, source = 'body') {
  return (req, res, next) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));
      return next(new ValidationError('Please check the submitted values', details));
    }
    req[source] = parsed.data;
    return next();
  };
}

module.exports = { validate };
