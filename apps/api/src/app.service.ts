import { Injectable } from "@nestjs/common";

/** Respuesta del endpoint de salud. */
export interface HealthStatus {
  status: "ok";
  service: "edubba-api";
  phase: 1;
  timestamp: string;
}

@Injectable()
export class AppService {
  /**
   * Devuelve el estado de salud del servicio.
   * @returns objeto con estado, nombre de servicio y timestamp ISO
   */
  getHealth(): HealthStatus {
    return {
      status: "ok",
      service: "edubba-api",
      phase: 1,
      timestamp: new Date().toISOString(),
    };
  }
}
