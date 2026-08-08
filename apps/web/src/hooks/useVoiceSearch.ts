"use client";

/**
 * Hook de búsqueda por voz — Web Speech API en español de Perú (`es-PE`).
 *
 * Encapsula `SpeechRecognition` (con fallback al prefijo `webkit` de Chromium):
 * detecta soporte, gestiona la sesión de escucha y expone el transcript parcial
 * (feedback en vivo) y el final (para disparar la búsqueda real).
 *
 * SSR-safe: la detección de soporte ocurre en `useEffect` (nunca toca `window`
 * en render del servidor). Degrada con elegancia: si el navegador no soporta la
 * API, `isSupported` queda en `false` y el consumidor oculta/deshabilita el botón.
 */

import { useCallback, useEffect, useRef, useState } from "react";

/** Estado de la sesión de reconocimiento de voz. */
export type VoiceStatus = "idle" | "listening" | "processing";

/** Retorno del hook `useVoiceSearch`. */
export interface UseVoiceSearchResult {
  /** `true` si el navegador soporta `SpeechRecognition`. */
  isSupported: boolean;
  /** Estado actual de la escucha. */
  status: VoiceStatus;
  /** Transcript parcial en vivo mientras el usuario habla (feedback). */
  interimTranscript: string;
  /** Mensaje de error legible si el reconocimiento falló, o `null`. */
  error: string | null;
  /** Inicia la escucha (no-op si ya está activa o no hay soporte). */
  start: () => void;
  /** Detiene la escucha en curso. */
  stop: () => void;
}

/** Opciones del hook. */
export interface UseVoiceSearchOptions {
  /** Se invoca con el transcript final al terminar de hablar. */
  onResult: (transcript: string) => void;
}

/** Mensajes de error legibles por código de la Web Speech API. */
const ERROR_MESSAGES: Record<string, string> = {
  "not-allowed": "Permiso de micrófono denegado.",
  "service-not-allowed": "El reconocimiento de voz no está disponible.",
  "no-speech": "No se detectó voz. Inténtalo de nuevo.",
  "audio-capture": "No se detectó micrófono.",
  network: "Error de red durante el reconocimiento.",
};

/**
 * Gestiona una sesión de búsqueda por voz en `es-PE`.
 *
 * @param options callback con el transcript final
 * @returns soporte, estado, transcript parcial y controles de escucha
 */
export function useVoiceSearch(
  options: UseVoiceSearchOptions,
): UseVoiceSearchResult {
  const { onResult } = options;

  const [isSupported, setIsSupported] = useState(false);
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognition | null>(null);
  // Mantiene el último callback sin re-suscribir handlers en cada render.
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  // Detección de soporte en cliente (SSR-safe).
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    setIsSupported(typeof Ctor === "function");
  }, []);

  // Libera el reconocedor al desmontar.
  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  const stop = useCallback((): void => {
    recognitionRef.current?.stop();
  }, []);

  const start = useCallback((): void => {
    if (typeof window === "undefined") {
      return;
    }
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (typeof Ctor !== "function") {
      return;
    }
    // Si ya hay una sesión activa, no abrimos otra.
    if (recognitionRef.current) {
      return;
    }

    const recognition = new Ctor();
    recognition.lang = "es-PE";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    setError(null);
    setInterimTranscript("");
    setStatus("listening");

    recognition.onresult = (event) => {
      let interim = "";
      let final = "";
      // Recorre los resultados nuevos: acumula parciales y el final.
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result) {
          continue;
        }
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          final += transcript;
        } else {
          interim += transcript;
        }
      }

      if (final) {
        const cleaned = final.trim();
        setInterimTranscript("");
        setStatus("processing");
        if (cleaned) {
          onResultRef.current(cleaned);
        }
      } else {
        setInterimTranscript(interim);
      }
    };

    recognition.onerror = (event) => {
      // "aborted" es un cierre intencional (no es un error que mostrar).
      if (event.error !== "aborted") {
        setError(ERROR_MESSAGES[event.error] ?? "No se pudo reconocer la voz.");
      }
      setStatus("idle");
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setInterimTranscript("");
      setStatus("idle");
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
    } catch (startError) {
      // `start()` lanza si se invoca dos veces seguidas; degradamos sin crashear.
      console.warn("[Edubba] No se pudo iniciar el reconocimiento de voz:", startError);
      setStatus("idle");
      recognitionRef.current = null;
    }
  }, []);

  return { isSupported, status, interimTranscript, error, start, stop };
}
