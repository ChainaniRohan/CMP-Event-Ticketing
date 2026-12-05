import { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

export type ScannerStatus = 'idle' | 'starting' | 'scanning' | 'paused' | 'error';

interface UseQRScannerOptions {
  elementId: string;
  onScan: (decodedText: string) => void | Promise<void>;
  cooldownMs?: number;
}

export function useQRScanner({ elementId, onScan, cooldownMs = 2500 }: UseQRScannerOptions) {
  const [status, setStatus] = useState<ScannerStatus>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isMountedRef = useRef(true);
  const isHandlingScanRef = useRef(false);
  const lastScannedRef = useRef<{ text: string; at: number } | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const stopScanner = useCallback(async (nextStatus: ScannerStatus = 'idle') => {
    const instance = scannerRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Ignore stop errors if stream already closed
      }
      try {
        instance.clear();
      } catch {
        // Ignore DOM clear errors
      }
      scannerRef.current = null;
    }

    if (isMountedRef.current) {
      setStatus(nextStatus);
    }
  }, []);

  const startScanner = useCallback(async () => {
    setCameraError(null);
    setStatus('starting');
    isHandlingScanRef.current = false;

    try {
      await stopScanner('starting');

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'Camera access is unavailable in this browser. Please open over HTTPS or use manual Booking ID search below.'
        );
      }

      const qrScanner = new Html5Qrcode(elementId, {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      scannerRef.current = qrScanner;

      const config = {
        fps: 10,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
          const size = Math.max(180, Math.min(280, Math.floor(minEdge * 0.72)));
          return { width: size, height: size };
        },
        aspectRatio: 1.0,
      };

      const handleDecoded = async (decodedText: string) => {
        const now = Date.now();
        if (isHandlingScanRef.current) return;
        if (
          lastScannedRef.current &&
          lastScannedRef.current.text === decodedText &&
          now - lastScannedRef.current.at < cooldownMs
        ) {
          return;
        }

        isHandlingScanRef.current = true;
        lastScannedRef.current = { text: decodedText, at: now };

        // Pause/stop scanning immediately after a valid capture to prevent rapid duplicate hits
        await stopScanner('paused');

        try {
          await onScanRef.current(decodedText);
        } finally {
          isHandlingScanRef.current = false;
        }
      };

      try {
        await qrScanner.start(
          { facingMode: 'environment' },
          config,
          (text) => {
            void handleDecoded(text);
          },
          () => {
            // Frame had no QR code; normal during continuous scanning
          }
        );
      } catch (primaryErr) {
        // Fallback: enumerate cameras and pick the last/rear camera or default camera
        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (cameras.length > 0) {
          const rearCamera =
            cameras.find((cam) => /back|rear|environment/i.test(cam.label)) ??
            cameras[cameras.length - 1];
          await qrScanner.start(
            rearCamera.id,
            config,
            (text) => {
              void handleDecoded(text);
            },
            () => {}
          );
        } else {
          throw primaryErr;
        }
      }

      if (isMountedRef.current) {
        setStatus('scanning');
      }
    } catch (err) {
      await stopScanner('error');
      const rawMessage = err instanceof Error ? err.message : String(err);
      let friendly =
        'Unable to access camera. Please check browser permissions or use manual Booking ID search below.';

      if (/NotAllowedError|Permission|denied/i.test(rawMessage)) {
        friendly =
          'Camera permission was denied. Please allow camera access in your browser settings and tap "Start Scanner" again.';
      } else if (/NotFoundError|Requested device not found|no camera/i.test(rawMessage)) {
        friendly =
          'No camera detected on this device. You can still verify guests using the manual Booking ID / Token search below.';
      } else if (/HTTPS|secure/i.test(rawMessage)) {
        friendly =
          'Mobile browsers require HTTPS for camera scanning. Please open the app over HTTPS or use manual Booking ID search.';
      } else if (rawMessage) {
        friendly = rawMessage;
      }

      if (isMountedRef.current) {
        setCameraError(friendly);
        setStatus('error');
      }
    }
  }, [cooldownMs, elementId, stopScanner]);

  const scanAgain = useCallback(async () => {
    lastScannedRef.current = null;
    await startScanner();
  }, [startScanner]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      void stopScanner('idle');
    };
  }, [stopScanner]);

  return {
    status,
    cameraError,
    startScanner,
    stopScanner: () => stopScanner('idle'),
    scanAgain,
  };
}
