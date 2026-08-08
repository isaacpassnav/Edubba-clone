"use client";

/**
 * BarcodeScanner — modal de escaneo de código de barras con la cámara.
 *
 * Abre la cámara trasera del dispositivo y decodifica en vivo con
 * `BrowserMultiFormatReader` de `@zxing/browser` (EAN-13, Code 128, QR, etc.).
 * Al detectar un código, cierra el modal y devuelve el texto vía `onDetected`
 * (el SearchBar lo inyecta como término y dispara la búsqueda real).
 *
 * Detalles clave:
 * - Import DINÁMICO de ZXing: la librería sólo se carga en el cliente, evitando
 *   romper el render del servidor (SSR).
 * - Accesibilidad: `role="dialog"` modal, foco atrapado, cierre con `Esc` o
 *   botón con `aria-label`, y restauración del foco al elemento previo.
 * - Liberación de cámara: al cerrar se detiene el reader y se apagan todos los
 *   tracks del stream (evita dejar la cámara encendida).
 * - Errores degradados: permiso denegado / sin cámara / no soportado muestran un
 *   mensaje claro dentro del modal, nunca un crash.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Camera, Flashlight, FlashlightOff, X } from "lucide-react";

/** Props de `BarcodeScanner`. */
export interface BarcodeScannerProps {
  /** Si `true`, el modal está montado y la cámara activa. */
  open: boolean;
  /** Cierra el modal (libera la cámara). */
  onClose: () => void;
  /** Se invoca con el texto decodificado del código de barras/QR. */
  onDetected: (code: string) => void;
}

/** Estado de la sesión de escaneo. */
type ScanStatus = "starting" | "scanning" | "error";

/**
 * Controlador mínimo que `BrowserMultiFormatReader` expone para detener el
 * decodificado continuo. ZXing devuelve este objeto desde `decodeFromVideoDevice`.
 */
interface ZXingControls {
  /** Detiene el bucle de decodificado y libera el stream asociado. */
  stop: () => void;
}

/**
 * Constraints avanzadas no presentes en los tipos estándar del DOM
 * (`focusMode`/`torch` son del Image Capture spec, soportadas por Chrome móvil).
 */
interface AdvancedConstraints extends MediaTrackConstraintSet {
  focusMode?: string;
  torch?: boolean;
}

/** Capabilities del track que incluyen torch (no tipado en lib estándar). */
interface CameraCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

/**
 * Constraints de cámara para mejorar el enfoque del escaneo:
 *   - `facingMode: environment` → cámara trasera en móvil.
 *   - resolución alta `ideal` → más detalle del código (mejor decodificado).
 *   - `focusMode: continuous` → autofocus continuo (clave para que enfoque solo).
 * Se usa `ideal` (no `exact`) para degradar con elegancia si el equipo no lo soporta.
 */
const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: {
    facingMode: { ideal: "environment" },
    width: { ideal: 1280 },
    height: { ideal: 1280 },
    advanced: [{ focusMode: "continuous" } as AdvancedConstraints],
  },
};

/** Mensajes de error legibles por tipo de fallo de cámara. */
const ERROR_MESSAGES = {
  unsupported:
    "Tu navegador no permite el acceso a la cámara. Prueba con Chrome o Safari actualizados.",
  denied:
    "Permiso de cámara denegado. Habilítalo en los ajustes del navegador para escanear.",
  notFound: "No se detectó ninguna cámara en este dispositivo.",
  generic: "No se pudo iniciar la cámara. Inténtalo de nuevo.",
} as const;

/**
 * Traduce un error de `getUserMedia`/ZXing a un mensaje claro para el usuario.
 *
 * @param error error capturado al iniciar la cámara
 * @returns mensaje legible según el tipo de fallo
 */
function describeCameraError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return ERROR_MESSAGES.denied;
    }
    if (error.name === "NotFoundError" || error.name === "OverconstrainedError") {
      return ERROR_MESSAGES.notFound;
    }
  }
  return ERROR_MESSAGES.generic;
}

/**
 * Modal accesible que escanea un código de barras con la cámara.
 *
 * @param props control de apertura, cierre y callback de detección
 * @returns el overlay del escáner, o `null` si está cerrado
 */
export function BarcodeScanner({
  open,
  onClose,
  onDetected,
}: BarcodeScannerProps): JSX.Element | null {
  const videoRef = useRef<HTMLVideoElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<ZXingControls | null>(null);
  // Elemento que tenía el foco antes de abrir, para restaurarlo al cerrar.
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [status, setStatus] = useState<ScanStatus>("starting");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  /** Devuelve el track de vídeo activo del stream, o null. */
  const getVideoTrack = useCallback((): MediaStreamTrack | null => {
    const stream = videoRef.current?.srcObject;
    return stream instanceof MediaStream
      ? stream.getVideoTracks()[0] ?? null
      : null;
  }, []);

  /** Detiene el reader y apaga los tracks de vídeo (libera la cámara). */
  const stopCamera = useCallback((): void => {
    controlsRef.current?.stop();
    controlsRef.current = null;

    const video = videoRef.current;
    const stream = video?.srcObject;
    if (stream instanceof MediaStream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }
    if (video) {
      video.srcObject = null;
    }
    // Resetea el estado de la linterna (la cámara se apagó).
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  /**
   * Alterna la linterna (torch) del dispositivo, si la soporta.
   * Falla en silencio si el navegador/cámara no lo permite.
   */
  const toggleTorch = useCallback(async (): Promise<void> => {
    const track = getVideoTrack();
    if (!track) {
      return;
    }
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as AdvancedConstraints],
      });
      setTorchOn(next);
    } catch {
      // Algunos equipos no permiten cambiar torch en caliente: se ignora.
    }
  }, [getVideoTrack, torchOn]);

  /** Libera la cámara y notifica el cierre al contenedor. */
  const handleClose = useCallback((): void => {
    stopCamera();
    onClose();
  }, [stopCamera, onClose]);

  // Arranque/parada de la cámara ligado al estado `open`.
  useEffect(() => {
    if (!open) {
      return;
    }

    // Degradación: sin `mediaDevices` no hay acceso a cámara en este navegador.
    if (typeof navigator === "undefined" || !navigator.mediaDevices) {
      setStatus("error");
      setErrorMessage(ERROR_MESSAGES.unsupported);
      return;
    }

    let cancelled = false;
    setStatus("starting");
    setErrorMessage("");

    void (async () => {
      try {
        // Import dinámico: ZXing sólo entra en el bundle del cliente.
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (cancelled) {
          return;
        }

        const reader = new BrowserMultiFormatReader();
        const video = videoRef.current;
        if (!video) {
          return;
        }

        // `decodeFromConstraints` permite pasar constraints (cámara trasera +
        // autofocus continuo + resolución alta) para que el código enfoque mejor.
        const controls = await reader.decodeFromConstraints(
          CAMERA_CONSTRAINTS,
          video,
          (result, decodeError) => {
            if (cancelled) {
              return;
            }
            if (result) {
              const text = result.getText();
              stopCamera();
              onDetected(text);
              onClose();
            }
            // `decodeError` se emite en cada frame sin código: es esperado y se
            // ignora a propósito (no es un fallo de cámara).
            void decodeError;
          },
        );

        if (cancelled) {
          // El modal se cerró durante el `await`: liberamos de inmediato.
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setStatus("scanning");

        // Detecta si el dispositivo soporta linterna para ofrecer el toggle.
        const track = getVideoTrack();
        const caps =
          (track?.getCapabilities?.() as CameraCapabilities | undefined) ??
          undefined;
        if (!cancelled && caps?.torch) {
          setTorchSupported(true);
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        setStatus("error");
        setErrorMessage(describeCameraError(error));
      }
    })();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, onClose, onDetected, stopCamera, getVideoTrack]);

  // Guarda y restaura el foco al abrir/cerrar; mueve el foco al diálogo.
  useEffect(() => {
    if (!open) {
      return;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Enfoca el contenedor del diálogo tras montar.
    dialogRef.current?.focus();

    return () => {
      previousFocusRef.current?.focus();
    };
  }, [open]);

  /**
   * Atrapa el foco dentro del modal y cierra con `Esc`. Mantiene el `Tab`
   * cíclico entre los elementos enfocables del diálogo.
   */
  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusables || focusables.length === 0) {
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) {
        return;
      }
      const active = document.activeElement;

      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [handleClose],
  );

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={handleClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Escanear código de barras de un medicamento"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        onClick={(event) => event.stopPropagation()}
        className="relative w-full max-w-md overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xl focus:outline-none"
      >
        {/* Encabezado */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="flex items-center gap-2 font-display text-base text-text">
            <Camera aria-hidden="true" className="h-5 w-5 text-primary" />
            Escanear código
          </h2>
          <div className="flex items-center gap-1">
            {/* Linterna: solo si el dispositivo la soporta y la cámara está activa. */}
            {torchSupported && status === "scanning" && (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                aria-label={torchOn ? "Apagar linterna" : "Encender linterna"}
                aria-pressed={torchOn}
                className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  torchOn
                    ? "bg-primary/15 text-primary"
                    : "text-text-muted hover:bg-surface hover:text-text"
                }`}
              >
                {torchOn ? (
                  <Flashlight aria-hidden="true" className="h-5 w-5" />
                ) : (
                  <FlashlightOff aria-hidden="true" className="h-5 w-5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Cerrar escáner"
              className="flex h-11 w-11 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Cuerpo: vídeo o mensaje de error */}
        <div className="relative aspect-square bg-black">
          {status === "error" ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <Camera aria-hidden="true" className="h-10 w-10 text-text-muted" />
              <p role="alert" className="text-sm text-text">
                {errorMessage}
              </p>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                className="h-full w-full object-cover"
                muted
                playsInline
                aria-label="Vista de la cámara para escanear"
              />
              {/* Guía visual de encuadre */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <div className="h-2/3 w-4/5 rounded-xl border-2 border-primary/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
              {status === "starting" && (
                <p
                  role="status"
                  className="absolute inset-x-0 bottom-3 text-center text-sm text-white/90"
                >
                  Iniciando cámara…
                </p>
              )}
            </>
          )}
        </div>

        {/* Pie con instrucción */}
        {status !== "error" && (
          <p className="px-4 py-3 text-center text-xs text-text-muted">
            Apunta al código de barras del empaque (EAN-13, Code 128 o QR).
          </p>
        )}
      </div>
    </div>
  );
}
