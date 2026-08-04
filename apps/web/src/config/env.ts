import { serverEnvSchema } from "../../../../packages/clinical/src/validation/schemas.ts";

export function readServerEnv(environment = process.env) {
  return serverEnvSchema.parse(environment);
}
