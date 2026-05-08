/**
 * Middleware factory para validar req.body com Zod.
 *
 * Uso:
 *   router.post('/x', validateBody(schemaX), handler);
 *
 * Em caso de erro retorna 400 com lista de campos invalidos
 * (sem expor o schema interno - mensagens curtas e seguras).
 */

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const issues = result.error.issues.slice(0, 5).map((i) => ({
        path: i.path.join('.'),
        message: i.message
      }));
      return res.status(400).json({
        success: false,
        message: 'Dados invalidos',
        errors: issues
      });
    }
    req.validated = result.data;
    next();
  };
}

export function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: 'Parametros invalidos',
        errors: result.error.issues.slice(0, 5).map((i) => ({
          path: i.path.join('.'),
          message: i.message
        }))
      });
    }
    req.validatedQuery = result.data;
    next();
  };
}
