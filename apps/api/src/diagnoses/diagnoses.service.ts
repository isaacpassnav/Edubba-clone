/**
 * Servicio de Diagnósticos CIE-11 (ICD-11) de Edubba.
 *
 * Integra la API pública de la OMS (id.who.int) para buscar diagnósticos en
 * español usando la linearización MMS de CIE-11.
 *
 * AUTENTICACIÓN:
 *   La API ICD-11 usa OAuth2 client_credentials. El token dura ~1 hora. Se
 *   cachea en memoria (tokenCache) y se renueva automáticamente con un margen
 *   de 60 s antes del vencimiento, evitando llamadas innecesarias al servidor
 *   OAuth de la OMS en cada búsqueda.
 *
 * SEGURIDAD:
 *   - ICD_CLIENT_ID e ICD_CLIENT_SECRET son opcionales en el arranque para no
 *     bloquear la API si el módulo no está configurado. Si faltan, getAccessToken()
 *     lanza ServiceUnavailableException (503) y el controller lo expone al cliente
 *     con un mensaje claro, sin filtrar información del entorno.
 *   - El token OAuth nunca se loguea completo; solo se registra si fue renovado.
 *   - Los tags HTML que la OMS inyecta en `title` (<em class='found'>…</em>) se
 *     eliminan antes de devolver los resultados — evita XSS si el frontend los
 *     renderiza sin escape.
 *
 * DETALLE ENRIQUECIDO:
 *   getById() ahora resuelve parent y children en paralelo con fetchEntityBrief().
 *   CRÍTICO: las URIs de parent/child de la OMS vienen con `http://`. Si se hace
 *   fetch a http://id.who.int/... la OMS redirige a https y se pierde el header
 *   Authorization → 401. Por eso toHttps() convierte la URI antes de cada fetch.
 */

import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { HttpException, HttpStatus } from "@nestjs/common";
import { loadApiEnv } from "../env";

// ── Tipos internos ─────────────────────────────────────────────────────────────

/** Entrada cruda de la respuesta de búsqueda ICD-11. */
interface IcdDestinationEntity {
  /** URI canónico de la entidad, ej. "http://id.who.int/icd/entity/1234567890". */
  id: string;
  /** Título en español; puede incluir tags <em class='found'>…</em>. */
  title: string;
  /** Código CIE-11, ej. "CA00" — puede venir vacío string. */
  theCode?: string;
}

/** Respuesta completa del endpoint de búsqueda ICD-11. */
interface IcdSearchResponse {
  destinationEntities: IcdDestinationEntity[];
}

/** Token OAuth2 con su tiempo de expiración absoluta (ms epoch). */
interface TokenCache {
  token: string;
  /** Unix timestamp en ms en que expira el token (ya restado el margen de 60 s). */
  expiresAt: number;
}

/**
 * Término de índice crudo de la API MMS de la OMS.
 * Puede ser sinónimo (sin foundationReference) o entidad incluida (con foundationReference).
 */
interface IcdIndexTerm {
  label: { "@value": string };
  /** Presente solo cuando el indexTerm referencia una entidad específica de la ontología. */
  foundationReference?: string;
}

/**
 * Escala de postcoordinación de una entidad MMS.
 * Representa un eje de especificación adicional (ej. lateralidad, gravedad).
 */
interface IcdPostcoordinationScale {
  /** URI del eje, ej. "http://id.who.int/icd/schema/hasSeverity". */
  axisName: string;
  /** "true" si el postcoordinador es obligatorio para codificar la entidad. */
  requiredPostcoordination: string;
}

/**
 * Respuesta cruda del endpoint de entidad MMS de la API ICD-11.
 * Solo se extraen los campos relevantes para Edubba; el resto se ignora.
 */
interface IcdEntityResponse {
  /** Código CIE-11 (ej. "5A11"). Puede estar ausente en entidades sin código directo. */
  code?: string;
  /** Clasificación de la entidad dentro de la jerarquía MMS. */
  classKind?: string;
  /** Título de la entidad; puede contener tags <em class='found'>…</em>. */
  title?: { "@value": string };
  /** Definición clínica de la entidad; puede estar ausente. */
  definition?: { "@value": string };
  /**
   * Términos de índice: mezcla de sinónimos y entidades incluidas.
   * Discriminación: sin foundationReference → sinónimo; con → entidad incluida.
   */
  indexTerm?: IcdIndexTerm[];
  /** Lista de inclusiones con label (texto plano o con tags). */
  inclusion?: Array<{ label: { "@value": string } }>;
  /** Lista de exclusiones (diagnósticos diferenciales). */
  exclusion?: Array<{ label: { "@value": string } }>;
  /** URIs de las entidades padre en la jerarquía MMS. */
  parent?: string[];
  /** URIs de las entidades hijo directas. */
  child?: string[];
  /** Ejes de postcoordinación disponibles para esta entidad. */
  postcoordinationScale?: IcdPostcoordinationScale[];
  /** URL de navegación en el browser de la OMS. */
  browserUrl?: string;
}

/**
 * Entidad breve usada para representar parent y children en la respuesta
 * enriquecida de GET /diagnoses/:id.
 */
interface EntityBrief {
  id: string;
  code: string;
  title: string;
}

// ── Resultado público — búsqueda ───────────────────────────────────────────────

/** Diagnóstico CIE-11 normalizado devuelto por el endpoint de búsqueda. */
export interface DiagnosisResult {
  /** Código CIE-11 (ej. "CA00"). Vacío si la OMS no lo provee para la entidad. */
  code: string;
  /** Título en texto plano (sin tags HTML). */
  title: string;
  /** ID numérico extraído del URI (último segmento). */
  id: string;
  /** URI canónico completo de la entidad en la ontología ICD-11. */
  uri: string;
}

// ── Resultado público — detalle enriquecido ────────────────────────────────────

/** Especificador de postcoordinación para una entidad CIE-11. */
export interface DiagnosisSpecifier {
  /** Etiqueta en lenguaje natural del eje de postcoordinación (ej. "Gravedad"). */
  label: string;
  /** true si la OMS marca el postcoordinador como obligatorio para codificar. */
  required: boolean;
}

/**
 * Detalle enriquecido de un diagnóstico CIE-11 devuelto por GET /diagnoses/:id.
 *
 * Contrato de respuesta (200):
 * {
 *   id, code, title, classKind,
 *   definition: string | null,
 *   synonyms: string[],
 *   includes: string[],
 *   excludes: string[],
 *   parent: { id, code, title } | null,
 *   children: { id, code, title }[],
 *   specifiers: { label, required }[],
 *   browserUrl: string | null
 * }
 */
export interface DiagnosisDetail {
  /** Segmento numérico del URI de la entidad (mismo valor que el parámetro :id). */
  id: string;
  /** Código CIE-11 (ej. "5A11"). Cadena vacía si la OMS no lo provee. */
  code: string;
  /** Título en texto plano (sin tags HTML). */
  title: string;
  /** Clasificación jerárquica: "chapter" | "block" | "category". */
  classKind: string;
  /** Definición clínica; null si la OMS no la provee para la entidad. */
  definition: string | null;
  /** Sinónimos de la entidad (indexTerm sin foundationReference, excluyendo el título). */
  synonyms: string[];
  /**
   * Términos incluidos: unión de inclusion[].label e indexTerm con foundationReference.
   * Deduplicados por texto.
   */
  includes: string[];
  /** Términos de exclusión (diagnósticos diferenciales). Array vacío si no existen. */
  excludes: string[];
  /** Entidad padre inmediata en la jerarquía MMS; null si es raíz o si falla la resolución. */
  parent: EntityBrief | null;
  /** Entidades hijo directas (máx. 12). */
  children: EntityBrief[];
  /** Ejes de postcoordinación disponibles para refinar el código. */
  specifiers: DiagnosisSpecifier[];
  /** URL de navegación en la web de la OMS; null si no disponible. */
  browserUrl: string | null;
}

// ── Constantes ────────────────────────────────────────────────────────────────

/** Margen de renovación del token antes de su expiración real (en ms). */
const TOKEN_REFRESH_MARGIN_MS = 60_000;

/** Número máximo de resultados que se retornan al cliente. */
const MAX_RESULTS = 20;

/** Número máximo de hijos que se resuelven en paralelo en getById(). */
const MAX_CHILDREN = 12;

/** Regex para eliminar cualquier tag HTML de los títulos de la OMS. */
const HTML_TAG_REGEX = /<[^>]*>/g;

/**
 * Mapa de últimos segmentos de axisName de la OMS a etiquetas en lenguaje natural.
 * Los ejes no mapeados se humanizan quitando "has" y separando camelCase.
 */
const AXIS_LABEL_MAP: Record<string, string> = {
  hasCausingCondition: "Causa subyacente o enfermedad asociada",
  hasSeverity: "Gravedad",
  hasManifestation: "Manifestación",
  hasCourse: "Evolución / curso",
  hasTemporalPattern: "Patrón temporal",
  hasLaterality: "Lateralidad",
};

// ─────────────────────────────────────────────────────────────────────────────

@Injectable()
export class DiagnosesService {
  private readonly logger = new Logger(DiagnosesService.name);

  /** Caché en memoria del token OAuth2 activo. null = sin token válido. */
  private tokenCache: TokenCache | null = null;

  /**
   * Obtiene un Bearer token válido para la API ICD-11.
   *
   * Devuelve el token cacheado si todavía es válido (considerando un margen de
   * 60 s). Si expiró o no existe, solicita uno nuevo al servidor OAuth de la OMS.
   *
   * @returns Bearer token activo
   * @throws ServiceUnavailableException si ICD_CLIENT_ID o ICD_CLIENT_SECRET
   *         no están configurados en el entorno
   * @throws HttpException (502) si la OMS rechaza la solicitud de token
   */
  async getAccessToken(): Promise<string> {
    const env = loadApiEnv();

    // Las credenciales son opcionales en el schema; si faltan → 503 explícito.
    if (!env.ICD_CLIENT_ID || !env.ICD_CLIENT_SECRET) {
      throw new ServiceUnavailableException(
        "El módulo de diagnósticos (CIE-11) aún no está configurado.",
      );
    }

    const now = Date.now();

    // Retornar token cacheado si sigue vigente (con margen de seguridad).
    if (this.tokenCache && now < this.tokenCache.expiresAt) {
      return this.tokenCache.token;
    }

    // Solicitar token nuevo.
    this.logger.log("Renovando token OAuth2 de la API ICD-11 (OMS).");

    const body = new URLSearchParams({
      client_id: env.ICD_CLIENT_ID,
      client_secret: env.ICD_CLIENT_SECRET,
      scope: "icdapi_access",
      grant_type: "client_credentials",
    });

    let tokenResponse: Response;
    try {
      tokenResponse = await fetch(env.ICD_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error de red";
      throw new HttpException(
        `No se pudo conectar con el servidor OAuth de la OMS: ${msg}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    if (!tokenResponse.ok) {
      // No incluimos el cuerpo completo para no filtrar credenciales en logs.
      throw new HttpException(
        `El servidor OAuth de la OMS respondió ${tokenResponse.status}. Verifique las credenciales ICD.`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    const tokenData = (await tokenResponse.json()) as {
      access_token: string;
      expires_in: number;
    };

    // Calcular expiresAt restando el margen de renovación para anticipar la caducidad.
    const expiresAt =
      now + tokenData.expires_in * 1_000 - TOKEN_REFRESH_MARGIN_MS;

    this.tokenCache = { token: tokenData.access_token, expiresAt };

    return this.tokenCache.token;
  }

  /**
   * Busca diagnósticos CIE-11 en español contra la API de la OMS.
   *
   * Llama al endpoint MMS Search con `Accept-Language: es` para recibir los
   * títulos en español. Los resultados se mapean a DiagnosisResult y se limitan
   * a MAX_RESULTS para no saturar al cliente.
   *
   * @param query término de búsqueda (ya validado y saneado por el controller)
   * @param chapter filtro opcional por capítulo CIE-11 (ej. "06" = salud mental).
   *        Debe venir validado por el controller (`^[0-9]{2}$`). Si se omite, busca
   *        en toda la clasificación.
   * @returns array de diagnósticos normalizados (máx. 20)
   * @throws ServiceUnavailableException si las credenciales ICD no están configuradas
   * @throws HttpException (502) si la OMS devuelve un error HTTP
   * @throws HttpException (500) si la respuesta de la OMS no tiene el formato esperado
   */
  async search(query: string, chapter?: string): Promise<DiagnosisResult[]> {
    const token = await this.getAccessToken();
    const env = loadApiEnv();

    // chapterFilter restringe la búsqueda a un capítulo CIE-11 (ej. "06" = Cap. 6,
    // trastornos mentales). La OMS exige el número de capítulo con dos dígitos.
    const chapterParam =
      chapter !== undefined && chapter.length > 0
        ? `&chapterFilter=${encodeURIComponent(chapter)}`
        : "";

    const url =
      `${env.ICD_API_BASE}/icd/release/11/${env.ICD_RELEASE_ID}/mms/search` +
      `?q=${encodeURIComponent(query)}&flatResults=true${chapterParam}`;

    let icdResponse: Response;
    try {
      icdResponse = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          "API-Version": "v2",
          Accept: "application/json",
          // Español: la OMS devuelve títulos en el idioma solicitado.
          "Accept-Language": "es",
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error de red";
      throw new HttpException(
        `No se pudo conectar con la API CIE-11 de la OMS: ${msg}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    // Si la OMS responde 401, el token cacheado puede haberse invalidado anticipadamente
    // (ej. rotación de credenciales). Invalidamos la caché para que la próxima
    // petición fuerce una renovación.
    if (icdResponse.status === 401) {
      this.tokenCache = null;
      throw new HttpException(
        "El token de la API CIE-11 fue rechazado (401). Reintente la búsqueda.",
        HttpStatus.BAD_GATEWAY,
      );
    }

    if (!icdResponse.ok) {
      throw new HttpException(
        `La API CIE-11 de la OMS respondió ${icdResponse.status}.`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    const data = (await icdResponse.json()) as IcdSearchResponse;

    if (!Array.isArray(data.destinationEntities)) {
      // La OMS puede devolver un objeto sin destinationEntities si no hay resultados.
      return [];
    }

    return data.destinationEntities
      .slice(0, MAX_RESULTS)
      .map((entity) => this.mapEntity(entity));
  }

  /**
   * Transforma una entidad cruda de la OMS en DiagnosisResult normalizado.
   *
   * - Elimina tags HTML del título (la OMS envuelve los términos coincidentes
   *   con <em class='found'>…</em> para resaltarlos; el cliente Edubba aplica
   *   su propio resaltado).
   * - Extrae el ID numérico del URI canónico (último segmento de la ruta).
   *
   * @param entity entidad cruda del array destinationEntities
   * @returns DiagnosisResult listo para el cliente
   */
  private mapEntity(entity: IcdDestinationEntity): DiagnosisResult {
    // Limpieza de tags HTML: elimina cualquier <tag ...> o </tag>.
    const plainTitle = entity.title.replace(HTML_TAG_REGEX, "").trim();

    // El URI tiene forma "http://id.who.int/icd/entity/1234567890".
    // El último segmento es el ID numérico de la ontología.
    const numericId = this.extractIdFromUri(entity.id);

    return {
      code: entity.theCode ?? "",
      title: plainTitle,
      id: numericId,
      uri: entity.id,
    };
  }

  /**
   * Extrae el ID de entidad (último segmento del path) de un URI de la OMS.
   *
   * Ejemplo: "http://id.who.int/icd/entity/1234567890" → "1234567890"
   *
   * @param uri URI canónico de la entidad ICD-11
   * @returns último segmento del path del URI, o el URI completo si no hay "/"
   */
  private extractIdFromUri(uri: string): string {
    const segments = uri.split("/");
    return segments[segments.length - 1] ?? uri;
  }

  /**
   * Convierte un URI http:// de la OMS a https://.
   *
   * CRÍTICO: la OMS entrega los URIs de parent/child con `http://`. Si se hace
   * fetch directamente a esa URL, el servidor redirige a https y el header
   * Authorization se pierde en la redirección → 401. Forzar https evita el
   * round-trip y mantiene el header.
   *
   * @param uri URI posiblemente con esquema http
   * @returns URI garantizado con esquema https
   */
  private toHttps(uri: string): string {
    return uri.replace(/^http:/, "https:");
  }

  /**
   * Humaniza el último segmento de un axisName de postcoordinación de la OMS.
   *
   * Si el segmento está en AXIS_LABEL_MAP, devuelve la etiqueta mapeada.
   * Si no, quita el prefijo "has" y separa el camelCase con espacios.
   *
   * Ejemplo: "hasAffectedAnatomicStructure" → "Affected Anatomic Structure"
   *
   * @param axisUri URI del eje de postcoordinación
   * @returns etiqueta en lenguaje natural
   */
  private humanizeAxisName(axisUri: string): string {
    // Tomamos el último segmento del URI (ej. "hasSeverity").
    const segments = axisUri.split("/");
    const key = segments[segments.length - 1] ?? axisUri;

    // Lookup directo en el mapa conocido.
    if (key in AXIS_LABEL_MAP) {
      return AXIS_LABEL_MAP[key]!;
    }

    // Fallback: quitar prefijo "has" y separar camelCase con espacios.
    const withoutHas = key.startsWith("has") ? key.slice(3) : key;
    // Inserta espacio antes de cada mayúscula que siga a una minúscula.
    return withoutHas.replace(/([a-z])([A-Z])/g, "$1 $2");
  }

  /**
   * Obtiene el resumen breve (id, code, title) de una entidad ICD-11 por URI.
   *
   * Usado internamente para resolver parent y children en getById(). Es
   * best-effort: si el fetch falla por cualquier motivo devuelve null en lugar
   * de lanzar excepción, de modo que un hijo/padre no resuelto nunca tumba
   * toda la respuesta de getById().
   *
   * CRÍTICO: convierte el URI a https antes del fetch (ver toHttps()).
   *
   * @param uri URI canónico de la entidad (puede ser http:// o https://)
   * @returns EntityBrief con id, code y title limpios, o null si falla
   */
  private async fetchEntityBrief(uri: string): Promise<EntityBrief | null> {
    try {
      const token = await this.getAccessToken();
      const safeUri = this.toHttps(uri);

      const response = await fetch(safeUri, {
        headers: {
          Authorization: `Bearer ${token}`,
          "API-Version": "v2",
          Accept: "application/json",
          "Accept-Language": "es",
        },
      });

      if (!response.ok) {
        this.logger.warn(
          `fetchEntityBrief: OMS respondió ${response.status} para ${safeUri}`,
        );
        return null;
      }

      const entity = (await response.json()) as IcdEntityResponse;

      const rawTitle = entity.title?.["@value"] ?? "";
      const plainTitle = rawTitle.replace(HTML_TAG_REGEX, "").trim();
      const id = this.extractIdFromUri(uri);

      return {
        id,
        code: entity.code ?? "",
        title: plainTitle,
      };
    } catch (err) {
      // Cualquier error de red o de parseo se absorbe; la resiliencia es intencional.
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`fetchEntityBrief falló para ${uri}: ${msg}`);
      return null;
    }
  }

  /**
   * Obtiene el detalle enriquecido de una entidad CIE-11 por su ID numérico.
   *
   * Flujo:
   * 1. Obtiene la entidad principal del endpoint MMS de la OMS.
   * 2. Mapea sinónimos, términos incluidos y excluidos, definición y classKind.
   * 3. Resuelve el padre (1 fetch best-effort) y los hijos (hasta MAX_CHILDREN
   *    fetches en paralelo, best-effort).
   * 4. Mapea los ejes de postcoordinación a etiquetas legibles.
   *
   * SEGURIDAD: el parámetro `id` debe ser validado por el controller con un
   * regex estricto `^[A-Za-z0-9-]{1,40}$` antes de llegar aquí, previniendo
   * path-injection y SSRF.
   *
   * RESILIENCIA: si la resolución de parent o de algún child falla, ese ítem
   * se omite (parent→null, child se filtra). El error nunca cancela getById().
   *
   * @param id segmento numérico del URI de la entidad (ej. "1234567890")
   * @returns DiagnosisDetail enriquecido
   * @throws ServiceUnavailableException si las credenciales ICD no están configuradas
   * @throws NotFoundException si la OMS responde 404 (entidad no existe)
   * @throws HttpException (502) si la OMS devuelve cualquier otro error HTTP
   */
  async getById(id: string): Promise<DiagnosisDetail> {
    const token = await this.getAccessToken();
    const env = loadApiEnv();

    // Construimos la URL interpolando el id validado. El controller garantiza
    // que el id pasa el regex ^[A-Za-z0-9-]{1,40}$ antes de llamar aquí.
    const url = `${env.ICD_API_BASE}/icd/release/11/${env.ICD_RELEASE_ID}/mms/${id}`;

    let icdResponse: Response;
    try {
      icdResponse = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          "API-Version": "v2",
          Accept: "application/json",
          // Español: la OMS devuelve títulos y definiciones en el idioma solicitado.
          "Accept-Language": "es",
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error de red";
      throw new HttpException(
        `No se pudo conectar con la API CIE-11 de la OMS: ${msg}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    // 404 de la OMS → entidad no existe en la linearización MMS del release activo.
    if (icdResponse.status === 404) {
      throw new NotFoundException("Diagnóstico no encontrado.");
    }

    // 401 → token invalidado anticipadamente (ej. rotación de credenciales).
    // Invalidamos la caché para que la próxima petición fuerce renovación.
    if (icdResponse.status === 401) {
      this.tokenCache = null;
      throw new HttpException(
        "El token de la API CIE-11 fue rechazado (401). Reintente la búsqueda.",
        HttpStatus.BAD_GATEWAY,
      );
    }

    if (!icdResponse.ok) {
      throw new HttpException(
        `La API CIE-11 de la OMS respondió ${icdResponse.status}.`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    const data = (await icdResponse.json()) as IcdEntityResponse;

    // ── Normalización de campos base ───────────────────────────────────────────

    // Título: eliminar tags HTML que la OMS inyecta para resaltar coincidencias.
    const rawTitle = data.title?.["@value"] ?? "";
    const plainTitle = rawTitle.replace(HTML_TAG_REGEX, "").trim();

    // Definición: campo opcional; null si ausente (frecuente en blocks y chapters).
    const definition =
      data.definition?.["@value"]?.replace(HTML_TAG_REGEX, "").trim() ?? null;

    // classKind: describe el nivel jerárquico ("chapter", "block", "category").
    const classKind = data.classKind ?? "";

    // ── indexTerm: discriminar sinónimos vs. entidades incluidas ──────────────
    //
    // La OMS mezcla en indexTerm[] dos tipos de términos:
    //   - Sin foundationReference → sinónimo de la entidad actual.
    //   - Con foundationReference  → entidad incluida específica de la ontología.
    // Separamos ambos conjuntos y limpiamos tags HTML.

    const synonyms: string[] = [];
    const indexTermIncludes: string[] = [];

    for (const term of data.indexTerm ?? []) {
      const label = term.label["@value"].replace(HTML_TAG_REGEX, "").trim();
      if (!label) continue;

      if (term.foundationReference) {
        // Entidad incluida: va al grupo "includes".
        indexTermIncludes.push(label);
      } else {
        // Sinónimo: excluir si coincide exactamente con el título de la entidad
        // (la OMS a veces repite el título en indexTerm).
        if (label !== plainTitle) {
          synonyms.push(label);
        }
      }
    }

    // ── includes: unión de inclusion[].label + indexTermIncludes, deduplicado ─

    const inclusionLabels: string[] = (data.inclusion ?? [])
      .map((item) => item.label["@value"].replace(HTML_TAG_REGEX, "").trim())
      .filter((label) => label.length > 0);

    // Deduplicar usando Set (el orden: primero inclusion[], luego indexTerm con ref).
    const includesSet = new Set<string>([
      ...inclusionLabels,
      ...indexTermIncludes,
    ]);
    const includes = Array.from(includesSet);

    // ── excludes ──────────────────────────────────────────────────────────────

    const excludes: string[] = (data.exclusion ?? [])
      .map((item) => item.label["@value"].replace(HTML_TAG_REGEX, "").trim())
      .filter((label) => label.length > 0);

    // ── specifiers: postcoordinationScale → etiquetas legibles ────────────────

    const specifiers: DiagnosisSpecifier[] = (
      data.postcoordinationScale ?? []
    ).map((scale) => ({
      label: this.humanizeAxisName(scale.axisName),
      required: scale.requiredPostcoordination === "true",
    }));

    // ── Resolución best-effort de parent y children ────────────────────────────
    //
    // Hacemos los fetches en paralelo donde es posible.
    // Si alguno falla (error de red, 404, etc.) lo ignoramos silenciosamente:
    //   parent  → null
    //   child   → omitido del array
    // Esto garantiza que un timeout o error en la OMS nunca cancela el getById().

    // Parent: solo el primero (la OMS puede listar varios en casos excepcionales).
    const parentUri = data.parent?.[0];

    // Children: cap a MAX_CHILDREN para no saturar la OMS ni el cliente.
    const childUris = (data.child ?? []).slice(0, MAX_CHILDREN);

    // Lanzamos parent y todos los children en paralelo.
    const [parentResult, ...childResults] = await Promise.all([
      parentUri ? this.fetchEntityBrief(parentUri) : Promise.resolve(null),
      ...childUris.map((uri) => this.fetchEntityBrief(uri)),
    ]);

    const parent: EntityBrief | null = parentResult ?? null;

    // Filtramos los children que no se pudieron resolver (null) por errores best-effort.
    const children: EntityBrief[] = childResults.filter(
      (c): c is EntityBrief => c !== null,
    );

    // ── Respuesta final ────────────────────────────────────────────────────────

    return {
      id,
      code: data.code ?? "",
      title: plainTitle,
      classKind,
      definition,
      synonyms,
      includes,
      excludes,
      parent,
      children,
      specifiers,
      browserUrl: data.browserUrl ?? null,
    };
  }
}
