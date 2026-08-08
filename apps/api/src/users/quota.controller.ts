/**
 * Controlador de cuota — "CAPTCHA step-up".
 *
 * Expone `POST /api/quota/verify-captcha`: cuando un usuario agota su cuota diaria
 * de búsqueda (429), el frontend muestra un desafío Cloudflare Turnstile y envía el
 * token aquí. Si el token es válido, se RENUEVA la cuota (el techo efectivo sube un
 * bloque = límite base) hasta CAPTCHA_RENEWAL_MAX veces al día, y el frontend
 * reintenta la búsqueda. Un humano resuelve el desafío y sigue; un bot que no pasa
 * Turnstile queda frenado.
 *
 * Guards (orden importa): SupabaseAuthGuard (auth) → BanGuard (ban por cuenta).
 * Un usuario baneado o sin sesión no puede renovar.
 */

import {
  BadRequestException,
  Body,
  Controller,
  HttpException,
  HttpStatus,
  Ip,
  Post,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { CaptchaRenewalResponse } from "@medex/types";
import { SENSITIVE_THROTTLE } from "../common/throttle.config";
import { BanGuard } from "../auth/ban.guard";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { UsersService } from "./users.service";

/** Longitud máxima admitida para el token de Turnstile (anti-payload). */
const MAX_TOKEN_LENGTH = 4096;

/**
 * Cuerpo de POST /api/quota/verify-captcha.
 * `token` es el cf-turnstile-response obtenido por el widget en el cliente.
 */
interface VerifyCaptchaDto {
  token: string;
}

@ApiTags("quota")
@Controller("quota")
// BanGuard después de SupabaseAuthGuard (mismo orden que DrugsController).
@UseGuards(SupabaseAuthGuard, BanGuard)
export class QuotaController {
  constructor(private readonly usersService: UsersService) {}

  /**
   * Verifica un token de Turnstile y, si es válido, renueva la cuota diaria.
   *
   * @param body cuerpo con el `token` de Turnstile
   * @param auth claims del usuario autenticado (inyectados por guard)
   * @param ip IP del cliente (req.ip con trust proxy); usada en la ruta demo+IP
   * @returns estado de la renovación y la cuota resultante
   * @throws BadRequestException si falta el token o es inválido en forma
   * @throws HttpException 503 si el step-up no está configurado (sin TURNSTILE_SECRET_KEY)
   */
  @Post("verify-captcha")
  @Throttle(SENSITIVE_THROTTLE)
  @ApiOperation({
    summary:
      "Verifica un CAPTCHA (Turnstile) y renueva la cuota diaria de búsqueda si es válido.",
  })
  async verifyCaptcha(
    @Body() body: VerifyCaptchaDto,
    @CurrentAuth() auth: MedexAuthClaims,
    @Ip() ip: string,
  ): Promise<CaptchaRenewalResponse> {
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      throw new BadRequestException(
        "El campo 'token' es requerido y debe ser un token de Turnstile válido.",
      );
    }

    const user = await this.usersService.ensureUser(auth);

    const result = await this.usersService.verifyCaptchaAndRenew(
      user.id,
      user.plan,
      user.trial_ends_at,
      user.email,
      token,
      ip,
    );

    // Step-up no configurado en el backend: 503 (el frontend deja de ofrecerlo).
    if (result.status === "not_configured") {
      throw new HttpException(
        {
          error: "captcha_not_configured",
          message: "La verificación por CAPTCHA no está disponible.",
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    return {
      status: result.status,
      used: result.used,
      limit: result.limit,
      renewals_used: result.renewals,
      renewals_max: result.renewalsMax,
    };
  }
}
