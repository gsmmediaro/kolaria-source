// Cloudflare Workers forbid `new Function`/`eval` (EvalError at runtime), so
// Ajv can never compile a schema inside a Worker. @bible-strong/avatar-core
// compiles its avatar-definition schema at module scope, which crashes any
// page that renders KolariaMark. The bundled kolaria.avatar.json is already
// validated in dev/CI, so this pass-through validator is only skipping a
// redundant runtime re-check. Matches the `ajv/dist/2020.js` export shape:
// default class whose .compile() returns a validate() fn with .errors.
export default class Ajv2020Stub {
  compile() {
    const validate = () => true;
    validate.errors = null;
    return validate;
  }
}
