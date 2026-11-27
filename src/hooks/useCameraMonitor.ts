import { useCallback, useEffect, useRef, useState } from 'react';
import type { MonitorStatus, RoiRect } from '../types';

export type CaptureSource = 'screen' | 'camera' | 'demo';

export interface CapturedFrames {
  fullFrameBase64: string;
  roiCropBase64: string;
}

export function isScreenCaptureSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
}

interface UseCameraMonitorParams {
  enabled: boolean;
  sourceMode: CaptureSource;
  autoTrigger: boolean;
  roi: RoiRect;
  settleSeconds: number;
  cooldownSeconds: number;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  demoCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  isAnalyzing: boolean;
  onCapture: (frames: CapturedFrames) => void;
  onStreamEnded?: () => void;
}

const SAMPLE_W = 128;
const SAMPLE_H = 72;

function computeGrayDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return len > 0 ? sum / len : 0;
}

function sampleRoiGrayscale(
  source: HTMLVideoElement | HTMLCanvasElement,
  roi: RoiRect,
  scratchCanvas: HTMLCanvasElement
): Uint8ClampedArray | null {
  const sw =
    source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const sh =
    source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!sw || !sh) return null;

  scratchCanvas.width = SAMPLE_W;
  scratchCanvas.height = SAMPLE_H;
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const rx = Math.max(0, Math.floor(roi.x * sw));
  const ry = Math.max(0, Math.floor(roi.y * sh));
  const rw = Math.max(8, Math.floor(roi.w * sw));
  const rh = Math.max(8, Math.floor(roi.h * sh));

  ctx.drawImage(source, rx, ry, rw, rh, 0, 0, SAMPLE_W, SAMPLE_H);
  const rgba = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
  const gray = new Uint8ClampedArray(SAMPLE_W * SAMPLE_H);
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    gray[p] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  }
  return gray;
}

function extractFrames(
  source: HTMLVideoElement | HTMLCanvasElement,
  roi: RoiRect,
  highQuality: boolean
): CapturedFrames | null {
  const sw =
    source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const sh =
    source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!sw || !sh) return null;

  // 1. Full frame (capped at 1440px wide for digital PC screens, 1280px for mobile cam)
  const maxW = highQuality ? 1440 : 1280;
  const scale = Math.min(1, maxW / sw);
  const fw = Math.round(sw * scale);
  const fh = Math.round(sh * scale);
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = fw;
  fullCanvas.height = fh;
  const fCtx = fullCanvas.getContext('2d');
  if (!fCtx) return null;
  fCtx.drawImage(source, 0, 0, fw, fh);
  const fullDataUrl = fullCanvas.toDataURL('image/jpeg', highQuality ? 0.88 : 0.82);

  // 2. Crisp ROI crop for razor-sharp TrackMan data-tile OCR
  const rx = Math.max(0, Math.floor(roi.x * sw));
  const ry = Math.max(0, Math.floor(roi.y * sh));
  const rw = Math.max(16, Math.floor(roi.w * sw));
  const rh = Math.max(16, Math.floor(roi.h * sh));
  const cropScale = Math.min(1.5, 1280 / rw);
  const cw = Math.round(rw * cropScale);
  const ch = Math.round(rh * cropScale);
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cw;
  cropCanvas.height = ch;
  const cCtx = cropCanvas.getContext('2d');
  if (!cCtx) return null;
  cCtx.drawImage(source, rx, ry, rw, rh, 0, 0, cw, ch);
  const cropDataUrl = cropCanvas.toDataURL('image/jpeg', highQuality ? 0.94 : 0.9);

  return {
    fullFrameBase64: fullDataUrl.split(',')[1] || '',
    roiCropBase64: cropDataUrl.split(',')[1] || '',
  };
}

export function useCameraMonitor({
  enabled,
  sourceMode,
  autoTrigger,
  roi,
  settleSeconds,
  cooldownSeconds,
  videoRef,
  demoCanvasRef,
  isAnalyzing,
  onCapture,
  onStreamEnded,
}: UseCameraMonitorParams) {
  const [status, setStatus] = useState<MonitorStatus>('off');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [settleProgress, setSettleProgress] = useState(0);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [streamLabel, setStreamLabel] = useState<string | null>(null);
  const [streamNonce, setStreamNonce] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevGrayRef = useRef<Uint8ClampedArray | null>(null);
  const baselineGrayRef = useRef<Uint8ClampedArray | null>(null);
  const stateRef = useRef<{
    phase: 'watching' | 'motion' | 'settling' | 'cooldown';
    settleStartedAt: number;
    cooldownUntil: number;
  }>({
    phase: 'watching',
    settleStartedAt: 0,
    cooldownUntil: 0,
  });

  const roiRef = useRef(roi);
  roiRef.current = roi;
  const onCaptureRef = useRef(onCapture);
  onCaptureRef.current = onCapture;
  const onStreamEndedRef = useRef(onStreamEnded);
  onStreamEndedRef.current = onStreamEnded;
  const isAnalyzingRef = useRef(isAnalyzing);
  isAnalyzingRef.current = isAnalyzing;

  const isDigitalFeed = sourceMode === 'screen' || sourceMode === 'demo';

  // Screen Wake Lock so the phone or bay monitor never dims during a session
  useEffect(() => {
    if (!enabled) {
      setWakeLockActive(false);
      return;
    }

    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: {
            request: (type: 'screen') => Promise<{ release: () => Promise<void> }>;
          };
        };
        if (nav.wakeLock && !cancelled) {
          sentinel = await nav.wakeLock.request('screen');
          setWakeLockActive(true);
        }
      } catch {
        setWakeLockActive(false);
      }
    };

    acquire();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      sentinel?.release().catch(() => {});
      setWakeLockActive(false);
    };
  }, [enabled]);

  // Capture stream lifecycle (PC Window Capture OR Mobile Rear Camera)
  useEffect(() => {
    const stopActiveStream = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      setStreamLabel(null);
    };

    if (!enabled || sourceMode === 'demo') {
      stopActiveStream();
      setErrorMsg(null);
      setStatus(enabled ? 'watching' : 'off');
      prevGrayRef.current = null;
      baselineGrayRef.current = null;
      stateRef.current = { phase: 'watching', settleStartedAt: 0, cooldownUntil: 0 };
      return;
    }

    let cancelled = false;
    setStatus('starting');
    setErrorMsg(null);

    const startStream = async () => {
      try {
        let stream: MediaStream;

        if (sourceMode === 'screen') {
          if (!isScreenCaptureSupported()) {
            throw new Error(
              'Window capture is only available in desktop browsers (Chrome/Edge on the TrackMan PC). Use Live Cam on your phone.'
            );
          }
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: {
              frameRate: { ideal: 10, max: 15 },
            },
            audio: false,
          });
        } else {
          if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error(
              'Camera requires HTTPS on Android Chrome. Use Test Screen locally, or open via HTTPS.'
            );
          }
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          setStreamLabel(videoTrack.label || (sourceMode === 'screen' ? 'TrackMan Window' : 'Rear Camera'));
          videoTrack.addEventListener('ended', () => {
            if (cancelled) return;
            stopActiveStream();
            setStatus('off');
            onStreamEndedRef.current?.();
          });
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        prevGrayRef.current = null;
        baselineGrayRef.current = null;
        stateRef.current = { phase: 'watching', settleStartedAt: 0, cooldownUntil: 0 };
        setStatus('watching');
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? sourceMode === 'screen'
              ? 'Window picker was cancelled — tap "Capture TrackMan Window" to choose your TPS window.'
              : 'Camera permission was denied.'
            : err instanceof Error
              ? err.message
              : 'Unable to start video capture.';
        setErrorMsg(msg);
        setStatus('error');
      }
    };

    startStream();

    return () => {
      cancelled = true;
      stopActiveStream();
    };
  }, [enabled, sourceMode, videoRef, streamNonce]);

  const resetBaseline = useCallback(() => {
    prevGrayRef.current = null;
    baselineGrayRef.current = null;
    stateRef.current = { phase: 'watching', settleStartedAt: 0, cooldownUntil: 0 };
    setSettleProgress(0);
  }, []);

  const repickWindow = useCallback(() => {
    setStreamNonce((n) => n + 1);
  }, []);

  // ROI pixel-diff + settle monitoring loop
  useEffect(() => {
    if (!enabled || !autoTrigger) {
      if (enabled && status !== 'error' && status !== 'starting') {
        setStatus(isAnalyzing ? 'analyzing' : 'watching');
      }
      setSettleProgress(0);
      return;
    }

    if (!scratchCanvasRef.current) {
      scratchCanvasRef.current = document.createElement('canvas');
    }

    // Tighter thresholds for lossless PC Screen Capture (zero camera sensor noise!)
    const motionThresh = isDigitalFeed ? 2.8 : 7.0;
    const settleEps = isDigitalFeed ? 1.2 : 3.8;
    const newShotBaseDiff = isDigitalFeed ? 2.0 : 5.5;

    const timer = window.setInterval(() => {
      if (isAnalyzingRef.current) {
        setStatus('analyzing');
        setSettleProgress(0);
        return;
      }

      const source = sourceMode === 'demo' ? demoCanvasRef.current : videoRef.current;
      if (!source || !scratchCanvasRef.current) return;

      const gray = sampleRoiGrayscale(source, roiRef.current, scratchCanvasRef.current);
      if (!gray) return;

      const now = Date.now();
      const st = stateRef.current;

      if (!baselineGrayRef.current) {
        baselineGrayRef.current = gray;
        prevGrayRef.current = gray;
        setStatus('watching');
        return;
      }

      const frameDiff = prevGrayRef.current
        ? computeGrayDiff(gray, prevGrayRef.current)
        : 0;
      const baseDiff = computeGrayDiff(gray, baselineGrayRef.current);
      prevGrayRef.current = gray;

      if (st.phase === 'cooldown') {
        if (now < st.cooldownUntil) {
          setStatus('cooldown');
          setSettleProgress(0);
          return;
        }
        st.phase = 'watching';
        baselineGrayRef.current = gray;
        setStatus('watching');
        return;
      }

      if (st.phase === 'watching') {
        if (frameDiff >= motionThresh || baseDiff >= motionThresh + 1.2) {
          st.phase = 'motion';
          st.settleStartedAt = 0;
          setStatus('motion');
          setSettleProgress(0);
        } else {
          setStatus('watching');
        }
        return;
      }

      if (st.phase === 'motion') {
        if (frameDiff <= settleEps) {
          st.phase = 'settling';
          st.settleStartedAt = now;
          setStatus('settling');
          setSettleProgress(0.1);
        }
        return;
      }

      if (st.phase === 'settling') {
        if (frameDiff > settleEps + 1.0) {
          st.phase = 'motion';
          st.settleStartedAt = 0;
          setStatus('motion');
          setSettleProgress(0);
          return;
        }

        const elapsed = (now - st.settleStartedAt) / 1000;
        const pct = Math.min(1, elapsed / Math.max(0.4, settleSeconds));
        setSettleProgress(pct);

        if (elapsed >= settleSeconds) {
          if (baseDiff >= newShotBaseDiff) {
            const frames = extractFrames(source, roiRef.current, isDigitalFeed);
            baselineGrayRef.current = gray;
            st.phase = 'cooldown';
            st.cooldownUntil = now + Math.max(2, cooldownSeconds) * 1000;
            setSettleProgress(0);
            if (frames) {
              setStatus('analyzing');
              onCaptureRef.current(frames);
            }
          } else {
            st.phase = 'watching';
            setStatus('watching');
            setSettleProgress(0);
          }
        }
      }
    }, 350);

    return () => window.clearInterval(timer);
  }, [
    enabled,
    sourceMode,
    isDigitalFeed,
    autoTrigger,
    settleSeconds,
    cooldownSeconds,
    videoRef,
    demoCanvasRef,
    isAnalyzing,
    status,
  ]);

  const manualSnap = useCallback((): boolean => {
    const source = sourceMode === 'demo' ? demoCanvasRef.current : videoRef.current;
    if (!source) return false;
    const frames = extractFrames(source, roiRef.current, isDigitalFeed);
    if (!frames) return false;
    if (scratchCanvasRef.current) {
      const gray = sampleRoiGrayscale(source, roiRef.current, scratchCanvasRef.current);
      if (gray) baselineGrayRef.current = gray;
    }
    stateRef.current = {
      phase: 'cooldown',
      settleStartedAt: 0,
      cooldownUntil: Date.now() + Math.max(2, cooldownSeconds) * 1000,
    };
    setSettleProgress(0);
    onCaptureRef.current(frames);
    return true;
  }, [sourceMode, isDigitalFeed, demoCanvasRef, videoRef, cooldownSeconds]);

  return {
    status: isAnalyzing ? ('analyzing' as MonitorStatus) : status,
    errorMsg,
    settleProgress,
    wakeLockActive,
    streamLabel,
    manualSnap,
    resetBaseline,
    repickWindow,
  };
}
