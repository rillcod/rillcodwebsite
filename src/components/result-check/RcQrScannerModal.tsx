'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { QrCode, Camera, X, Upload, AlertCircle } from 'lucide-react';
import { resolveResultCheckTarget } from '@/lib/access-card-code';

interface RcQrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (targetCode: string) => void;
  /** When true, accepts any Rillcod QR (Performance, Proposal, MOU, Verification, Finance) instead of RC card codes only. */
  acceptAnyRillcodQr?: boolean;
  title?: string;
  subtitle?: string;
}

export default function RcQrScannerModal({
  open,
  onClose,
  onDetected,
  acceptAnyRillcodQr = false,
  title,
  subtitle,
}: RcQrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [detectorSupported, setDetectorSupported] = useState(true);
  const [manualInput, setManualInput] = useState('');

  const stopCamera = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setStarting(false);
  }, []);

  const handleDecodedRaw = useCallback(
    (rawValue: string) => {
      const cleaned = String(rawValue || '').trim();
      if (!cleaned) return false;
      if (acceptAnyRillcodQr) {
        stopCamera();
        onDetected(cleaned);
        return true;
      }
      const target = resolveResultCheckTarget(cleaned);
      if (!target) {
        setErrorMsg('QR code detected, but it is not a valid Rillcod RC Card code. Try scanning the card again.');
        return false;
      }
      stopCamera();
      onDetected(target);
      return true;
    },
    [acceptAnyRillcodQr, onDetected, stopCamera],
  );

  const startLiveScanner = useCallback(async () => {
    setErrorMsg('');
    const hasBD = typeof window !== 'undefined' && 'BarcodeDetector' in window;
    setDetectorSupported(hasBD);

    if (!navigator?.mediaDevices?.getUserMedia) {
      setErrorMsg('Camera access is not available in this browser. Upload a photo of the QR card or enter the RC code manually.');
      return;
    }

    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      setStarting(false);

      if (!hasBD) {
        setErrorMsg('Live auto-scan is limited on this browser. Point at the card or tap "Scan from Photo" below.');
        return;
      }

      const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      let lastCheck = 0;

      const tick = async (now: number) => {
        if (!streamRef.current || !videoRef.current) return;
        if (now - lastCheck >= 220 && videoRef.current.readyState >= 2) {
          lastCheck = now;
          try {
            const codes = await detector.detect(videoRef.current);
            if (Array.isArray(codes) && codes.length > 0 && codes[0]?.rawValue) {
              const matched = handleDecodedRaw(String(codes[0].rawValue));
              if (matched) return;
            }
          } catch {
            // keep scanning
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (err: any) {
      setStarting(false);
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg('Camera permission was denied. Allow camera access or tap "Scan from Photo" below.');
      } else {
        setErrorMsg('Could not open camera on this device. Tap "Scan from Photo" or type the RC code.');
      }
    }
  }, [handleDecodedRaw]);

  useEffect(() => {
    if (open) {
      void startLiveScanner();
    } else {
      stopCamera();
      setErrorMsg('');
    }
    return () => stopCamera();
  }, [open, startLiveScanner, stopCamera]);

  const handlePhotoUpload = async (file: File) => {
    setErrorMsg('');
    if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
      setErrorMsg('This browser does not support built-in QR image decoding. Please type the 8-character RC code directly.');
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(bitmap);
      bitmap.close?.();
      if (Array.isArray(codes) && codes.length > 0 && codes[0]?.rawValue) {
        handleDecodedRaw(String(codes[0].rawValue));
      } else {
        setErrorMsg('No QR code found in that photo. Make sure the QR code on the RC card is sharp and well-lit.');
      }
    } catch {
      setErrorMsg('Could not read that photo. Please try a clearer image or type the RC code.');
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[10060] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan RC Card QR Code"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-border bg-card text-foreground shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground">
              <QrCode className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-black leading-tight text-foreground">{title || 'Scan RC Result Card'}</h2>
              <p className="text-[11px] text-muted-foreground truncate">{subtitle || 'Point camera at the QR code on the card'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close QR scanner"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-muted transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Camera viewport */}
        <div className="p-4 space-y-3">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-slate-950 border border-border flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
            />
            {cameraActive && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-48 w-48 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
              </div>
            )}
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white">
                <Camera className="h-8 w-8 text-slate-300" />
                <p className="text-xs font-bold text-slate-200">
                  {starting ? 'Starting rear camera…' : 'Camera paused'}
                </p>
              </div>
            )}
          </div>

          {errorMsg && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10 p-3 text-xs font-semibold text-rose-900 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <p>{errorMsg}</p>
            </div>
          )}

          {/* Actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors"
            >
              <Upload className="h-4 w-4" />
              <span>Scan from Photo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                void startLiveScanner();
              }}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-primary dark:text-primary-foreground px-3 py-2 text-xs font-black text-white transition-colors"
            >
              <Camera className="h-4 w-4" />
              <span>{cameraActive ? 'Restart Camera' : 'Open Camera'}</span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handlePhotoUpload(f);
            }}
          />

          {/* Manual Code / Link Fallback for Desktop & Accessibility */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = manualInput.trim();
              if (!val) return;
              const ok = handleDecodedRaw(val);
              if (ok) setManualInput('');
            }}
            className="flex items-center gap-2 pt-1 border-t border-border"
          >
            <input
              type="text"
              aria-label="Enter RC card code or document reference manually"
              value={manualInput}
              onChange={(e) => {
                setManualInput(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={acceptAnyRillcodQr ? 'Or type code (RC-…, PROP-…, INV-…)' : 'Or type RC code (e.g. RC-1234)'}
              className="flex-1 min-h-10 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={!manualInput.trim()}
              className="min-h-10 shrink-0 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:opacity-40 px-3.5 py-2 text-xs font-black text-white transition-colors"
            >
              Open
            </button>
          </form>

          {!detectorSupported && (
            <p className="text-center text-[11px] text-muted-foreground">
              Tip: Your phone&apos;s built-in Camera app can also scan any Rillcod QR card directly.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
