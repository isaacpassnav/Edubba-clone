/**
 * Tipos ambientales mínimos para la Web Speech API (reconocimiento de voz).
 *
 * Los `lib.dom.d.ts` de TypeScript no incluyen `SpeechRecognition` de forma
 * estable, por lo que declaramos aquí la superficie estricta que Edubba usa
 * (sin `any`): construir el reconocedor, configurar idioma/resultados parciales,
 * arrancar/parar y leer transcripciones. Cubre tanto la API estándar como el
 * prefijo `webkit` de Chromium.
 */

export {};

declare global {

/** Resultado individual del reconocimiento (una alternativa de transcripción). */
interface SpeechRecognitionAlternative {
  /** Texto reconocido. */
  readonly transcript: string;
  /** Confianza estimada del motor (0–1). */
  readonly confidence: number;
}

/** Conjunto de alternativas para un segmento, marcado como final o parcial. */
interface SpeechRecognitionResult {
  /** `true` cuando el segmento ya no cambiará (transcripción definitiva). */
  readonly isFinal: boolean;
  /** Número de alternativas disponibles. */
  readonly length: number;
  /** Accede a la alternativa `index`. */
  item(index: number): SpeechRecognitionAlternative;
  readonly [index: number]: SpeechRecognitionAlternative;
}

/** Lista de resultados acumulados de la sesión de reconocimiento. */
interface SpeechRecognitionResultList {
  readonly length: number;
  item(index: number): SpeechRecognitionResult;
  readonly [index: number]: SpeechRecognitionResult;
}

/** Evento emitido cuando hay nuevos resultados de transcripción. */
interface SpeechRecognitionEvent extends Event {
  /** Índice del primer resultado nuevo en `results`. */
  readonly resultIndex: number;
  /** Resultados acumulados (parciales y finales). */
  readonly results: SpeechRecognitionResultList;
}

/** Códigos de error que puede emitir el reconocedor. */
type SpeechRecognitionErrorCode =
  | "no-speech"
  | "aborted"
  | "audio-capture"
  | "network"
  | "not-allowed"
  | "service-not-allowed"
  | "bad-grammar"
  | "language-not-supported";

/** Evento de error del reconocimiento de voz. */
interface SpeechRecognitionErrorEvent extends Event {
  /** Código del error ocurrido. */
  readonly error: SpeechRecognitionErrorCode;
  /** Mensaje legible adicional (opcional). */
  readonly message: string;
}

/** Instancia del reconocedor de voz (superficie usada por Edubba). */
interface SpeechRecognition extends EventTarget {
  /** Idioma BCP-47 del reconocimiento (p. ej. `"es-PE"`). */
  lang: string;
  /** Si `true`, emite resultados parciales mientras el usuario habla. */
  interimResults: boolean;
  /** Si `true`, sigue escuchando tras la primera frase. */
  continuous: boolean;
  /** Número máximo de alternativas por resultado. */
  maxAlternatives: number;

  /** Inicia la captura y el reconocimiento. */
  start(): void;
  /** Detiene la captura tras procesar el audio pendiente. */
  stop(): void;
  /** Aborta de inmediato sin entregar resultados pendientes. */
  abort(): void;

  /** Nuevos resultados de transcripción disponibles. */
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  /** Error durante el reconocimiento. */
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  /** El reconocedor terminó (por stop, silencio o error). */
  onend: ((event: Event) => void) | null;
  /** El reconocedor comenzó a capturar audio. */
  onstart: ((event: Event) => void) | null;
}

/** Constructor del reconocedor de voz. */
interface SpeechRecognitionConstructor {
  new (): SpeechRecognition;
  prototype: SpeechRecognition;
}

  interface Window {
    /** Constructor estándar de reconocimiento de voz. */
    SpeechRecognition?: SpeechRecognitionConstructor;
    /** Constructor con prefijo de Chromium/WebKit. */
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}
