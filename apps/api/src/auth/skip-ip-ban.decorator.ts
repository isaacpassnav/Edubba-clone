/**
 * Decorador `@SkipIpBan()` — exime una ruta del IpBanGuard global.
 *
 * USO:
 *   Se aplica a endpoints de infraestructura (health checks, liveness) que:
 *   1. No deben tocar la base de datos (el IpBanGuard consulta `banned_ips`), y
 *   2. Los pinguea el orquestador (Koyeb) con mucha frecuencia — hacerles una
 *      query por request agota el pool de conexiones (connection_limit bajo).
 *
 *   El IpBanGuard lee esta metadata vía Reflector y, si está presente, deja pasar
 *   la petición sin consultar la DB.
 *
 * @example
 *   @Get("health")
 *   @SkipIpBan()
 *   getHealth() { ... }
 */

import { SetMetadata, type CustomDecorator } from "@nestjs/common";

/** Clave de metadata que marca una ruta como exenta del IpBanGuard. */
export const SKIP_IP_BAN_KEY = "skipIpBan";

/**
 * Marca el handler (o controlador) para que el IpBanGuard lo deje pasar sin
 * consultar `banned_ips`.
 *
 * @returns decorador que setea la metadata SKIP_IP_BAN_KEY = true
 */
export const SkipIpBan = (): CustomDecorator => SetMetadata(SKIP_IP_BAN_KEY, true);
