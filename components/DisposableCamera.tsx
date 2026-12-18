'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Camera,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ZoomIn,
  ZoomOut,
  ShieldAlert,
  Loader2,
} from 'lucide-react';

export type AspectRatioType = '1:1' | '4:3' | '16:9';

type UploadItemStatus = 'pending' | 'uploading' | 'success' | 'failed';

interface UploadQueueItem {
  id: string;
  blob: Blob;
  fileName: string;
  guestId: string;
  status: UploadItemStatus;
  error?: string;
  webViewLink?: string;
}

interface DisposableCameraProps {
  guestId?: string;
  weddingTitle?: string;
  weddingDate?: string;
  onUploadSuccess?: (data: { webViewLink: string; id: string }) => void;
}

export default function DisposableCamera({
  guestId = 'guest_001',
  weddingTitle = 'Adli & Rima',
  weddingDate = '16 Jan 2027',
  onUploadSuccess,
}: DisposableCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const thumbUrlRef = useRef<string | null>(null);
  const thumbTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueRef = useRef<UploadQueueItem[]>([]);
  const isProcessingQueueRef = useRef<boolean>(false);
  const onUploadSuccessRef = useRef(onUploadSuccess);

  useEffect(() => {
    onUploadSuccessRef.current = onUploadSuccess;
  }, [onUploadSuccess]);

  // Camera states
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioType>('4:3');
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [cameraError, setCameraError] = useState<{
    type: 'permission' | 'https' | 'in_use' | 'not_found' | 'generic';
    title: string;
    description: string;
    solution: string;
  } | null>(null);

  // Zoom states
  const [zoom, setZoom] = useState<number>(1.0);
  const [minZoom, setMinZoom] = useState<number>(1.0);
  const [maxZoom, setMaxZoom] = useState<number>(3.0);
  const [hasNativeZoom, setHasNativeZoom] = useState<boolean>(false);

  // Capture & Background Upload Queue states
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [recentThumbUrl, setRecentThumbUrl] = useState<string | null>(null);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [flashActive, setFlashActive] = useState<boolean>(false);
  const [flashKey, setFlashKey] = useState<number>(0);
  const [shotCount, setShotCount] = useState<number>(1);

  const showThumbnailWithCleanup = useCallback((nextUrl: string | null) => {
    if (thumbTimeoutRef.current) {
      clearTimeout(thumbTimeoutRef.current);
      thumbTimeoutRef.current = null;
    }
    if (thumbUrlRef.current) {
      URL.revokeObjectURL(thumbUrlRef.current);
    }
    thumbUrlRef.current = nextUrl;
    setRecentThumbUrl(nextUrl);

    if (nextUrl) {
      thumbTimeoutRef.current = setTimeout(() => {
        if (thumbUrlRef.current === nextUrl) {
          URL.revokeObjectURL(nextUrl);
          thumbUrlRef.current = null;
          setRecentThumbUrl(null);
        }
        thumbTimeoutRef.current = null;
      }, 1800);
    }
  }, []);

  // Revoke any active thumbnail ObjectURL and clear timers on unmount
  useEffect(() => {
    return () => {
      if (thumbTimeoutRef.current) {
        clearTimeout(thumbTimeoutRef.current);
      }
      if (flashTimeoutRef.current) {
        clearTimeout(flashTimeoutRef.current);
      }
      if (thumbUrlRef.current) {
        URL.revokeObjectURL(thumbUrlRef.current);
        thumbUrlRef.current = null;
      }
    };
  }, []);

  const syncQueue = useCallback((updater: (prev: UploadQueueItem[]) => UploadQueueItem[]) => {
    const next = updater(queueRef.current);
    queueRef.current = next;
    setUploadQueue(next);
  }, []);

  // Warn user before closing tab while uploads are still pending or uploading
  const hasActiveUploads = uploadQueue.some(
    (item) => item.status === 'pending' || item.status === 'uploading'
  );

  useEffect(() => {
    if (!hasActiveUploads) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [hasActiveUploads]);

  /**
   * Ratio calculation helper:
   * Maps UI aspect ratios to width/height ratio (portrait/disposable view)
   */
  const getAspectRatioValue = (ratio: AspectRatioType): number => {
    switch (ratio) {
      case '1:1':
        return 1.0;
      case '4:3':
        return 3 / 4; // 0.75 portrait classic 35mm
      case '16:9':
        return 9 / 16; // 0.5625 portrait story
      default:
        return 3 / 4;
    }
  };

  /**
   * Safely stop all active tracks on stream and release hardware locks
   */
  const stopActiveStream = () => {
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (e) {
          console.warn('Error stopping track:', e);
        }
      });
      activeStreamRef.current = null;
    }

    if (videoRef.current && videoRef.current.srcObject) {
      const currentSrcObject = videoRef.current.srcObject as MediaStream;
      currentSrcObject.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (e) {
          console.warn('Error stopping videoRef track:', e);
        }
      });
      videoRef.current.srcObject = null;
    }
  };

  /**
   * Robust camera initialization with fallback tiers and specific error classification
   */
  const startCamera = useCallback(
    async (mode: 'user' | 'environment', targetRatio: AspectRatioType) => {
      setIsInitializing(true);
      setCameraError(null);
      stopActiveStream();

      // Check HTTPS or Localhost context
      if (typeof window !== 'undefined') {
        const isLocalhost =
          window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1' ||
          window.location.hostname.endsWith('.localhost');

        if (!window.isSecureContext && !isLocalhost) {
          setCameraError({
            type: 'https',
            title: 'Koneksi HTTPS Diperlukan',
            description:
              'Browser memblokir akses media dan kamera pada koneksi HTTP yang tidak aman.',
            solution:
              'Akses web ini melalui protokol HTTPS (https://) atau jalankan pada localhost.',
          });
          setIsInitializing(false);
          return;
        }
      }

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError({
          type: 'generic',
          title: 'Kamera Tidak Didukung',
          description: 'Browser atau perangkat Anda tidak mendukung API MediaDevices/getUserMedia.',
          solution: 'Gunakan browser modern seperti Google Chrome, Safari, atau Firefox terbaru.',
        });
        setIsInitializing(false);
        return;
      }

      // Small pause to allow OS / browser hardware driver to fully release previous locks
      await new Promise((resolve) => setTimeout(resolve, 80));

      const ratioVal = getAspectRatioValue(targetRatio);

      // Tiered constraint strategy to prevent "Could not start video source"
      const constraintTiers: MediaStreamConstraints[] = [
        // Tier 1: Ideal high resolution + target aspect ratio
        {
          audio: false,
          video: {
            facingMode: { ideal: mode },
            aspectRatio: { ideal: ratioVal },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        },
        // Tier 2: Flexible resolution with facingMode
        {
          audio: false,
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        },
        // Tier 3: Basic facingMode only
        {
          audio: false,
          video: {
            facingMode: mode,
          },
        },
        // Tier 4: Fallback any video device
        {
          audio: false,
          video: true,
        },
      ];

      let newStream: MediaStream | null = null;
      let lastError: unknown = null;

      for (let i = 0; i < constraintTiers.length; i++) {
        try {
          newStream = await navigator.mediaDevices.getUserMedia(constraintTiers[i]);
          if (newStream) break;
        } catch (err) {
          lastError = err;
          // If permission was explicitly denied, don't keep trying fallback tiers
          if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
            break;
          }
        }
      }

      if (!newStream) {
        console.error('All camera constraint tiers failed. Last error:', lastError);

        let errorType: 'permission' | 'https' | 'in_use' | 'not_found' | 'generic' = 'generic';
        let title = 'Gagal Mengakses Kamera';
        let description = 'Terjadi kesalahan saat memulai sumber video kamera.';
        let solution = 'Muat ulang halaman dan pastikan perangkat kamera terpasang.';

        if (lastError instanceof DOMException || (lastError && typeof lastError === 'object' && 'name' in lastError)) {
          const domErr = lastError as DOMException;

          switch (domErr.name) {
            case 'NotAllowedError':
            case 'PermissionDeniedError':
              errorType = 'permission';
              title = 'Izin Kamera Ditolak';
              description = 'Akses ke kamera perangkat belum diizinkan oleh pengguna atau browser.';
              solution =
                'Klik ikon gembok / pengaturan situs di sebelah URL browser, ubah izin Kamera menjadi "Izinkan" (Allow), lalu coba lagi.';
              break;

            case 'NotReadableError':
            case 'TrackStartError':
              errorType = 'in_use';
              title = 'Kamera Sedang Digunakan (Hardware In Use)';
              description =
                'Sumber video tidak dapat dimulai ("Could not start video source"). Perangkat kamera sedang dipakai oleh tab browser lain atau aplikasi lain.';
              solution =
                'Tutup aplikasi yang memakai kamera (seperti Zoom, Google Meet, Teams, Skype, atau tab browser lain), lalu klik "Coba Lagi".';
              break;

            case 'NotFoundError':
            case 'DevicesNotFoundError':
              errorType = 'not_found';
              title = 'Kamera Tidak Ditemukan';
              description = 'Tidak ditemukan modul kamera aktif pada perangkat ini.';
              solution = 'Pastikan webcam atau kamera ponsel Anda terpasang dan berfungsi.';
              break;

            case 'OverconstrainedError':
              title = 'Kendala Format Kamera';
              description = 'Resolusi atau aspek rasio yang diminta tidak didukung oleh sensor kamera.';
              solution = 'Pilih aspek rasio lain atau coba ganti kamera depan/belakang.';
              break;

            default:
              description = domErr.message || description;
              break;
          }
        }

        setCameraError({
          type: errorType,
          title,
          description,
          solution,
        });
        setIsInitializing(false);
        return;
      }

      // Successful stream acquisition
      activeStreamRef.current = newStream;
      setStream(newStream);

      if (videoRef.current) {
        videoRef.current.srcObject = newStream;
      }

      // Check for native zoom capabilities
      try {
        const videoTrack = newStream.getVideoTracks()[0];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const capabilities = (videoTrack?.getCapabilities?.() as any) || {};

        if (capabilities.zoom) {
          setHasNativeZoom(true);
          setMinZoom(capabilities.zoom.min || 1.0);
          setMaxZoom(capabilities.zoom.max || 3.0);
          setZoom(Math.max(capabilities.zoom.min || 1.0, 1.0));
        } else {
          setHasNativeZoom(false);
          setMinZoom(1.0);
          setMaxZoom(3.0);
          setZoom(1.0);
        }
      } catch (capErr) {
        console.warn('Error reading track capabilities:', capErr);
        setHasNativeZoom(false);
      }

      setIsInitializing(false);
    },
    []
  );

  // Initialize or reconfigure camera when facingMode changes
  useEffect(() => {
    startCamera(facingMode, aspectRatio);

    return () => {
      stopActiveStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facingMode]);

  /**
   * Switch between front and back camera
   */
  const handleToggleCamera = () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
  };

  /**
   * Switch Aspect Ratio (1:1, 4:3, 16:9)
   */
  const handleAspectRatioChange = (newRatio: AspectRatioType) => {
    if (newRatio === aspectRatio) return;
    setAspectRatio(newRatio);

    // If native stream supports dynamic constraint updates, apply it
    if (stream) {
      const track = stream.getVideoTracks()[0];
      if (track && typeof track.applyConstraints === 'function') {
        const ratioVal = getAspectRatioValue(newRatio);
        track
          .applyConstraints({
            aspectRatio: { ideal: ratioVal },
          })
          .catch((err) => {
            console.warn('Dynamic aspect ratio constraint adjustment notice:', err);
          });
      }
    }
  };

  /**
   * Apply Zoom level (Hardware native with CSS transform fallback)
   */
  const handleZoomChange = async (newZoom: number) => {
    const clampedZoom = Math.min(Math.max(newZoom, minZoom), maxZoom);
    setZoom(clampedZoom);

    if (hasNativeZoom && stream) {
      const track = stream.getVideoTracks()[0];
      if (track && typeof track.applyConstraints === 'function') {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (track as any).applyConstraints({
            advanced: [{ zoom: clampedZoom }],
          });
        } catch (zoomErr) {
          console.warn('Native zoom constraint failed, using CSS fallback:', zoomErr);
        }
      }
    }
  };

  /**
   * Sequential FIFO background upload worker (1 request at a time)
   */
  const processQueue = useCallback(async () => {
    if (isProcessingQueueRef.current) return;
    isProcessingQueueRef.current = true;

    try {
      while (true) {
        const nextItem = queueRef.current.find((item) => item.status === 'pending');
        if (!nextItem) break;

        syncQueue((prev) =>
          prev.map((item) =>
            item.id === nextItem.id ? { ...item, status: 'uploading', error: undefined } : item
          )
        );

        try {
          const formData = new FormData();
          formData.append('photo', nextItem.blob, nextItem.fileName);
          formData.append('guest_id', nextItem.guestId);

          const response = await fetch('/api/upload-drive', {
            method: 'POST',
            body: formData,
          });

          const rawText = await response.text();
          let result: {
            success?: boolean;
            error?: string;
            details?: string;
            data?: { webViewLink?: string; id?: string };
          } = {};

          try {
            result = JSON.parse(rawText);
          } catch (parseErr) {
            console.error('Upload response is not valid JSON:', {
              fileName: nextItem.fileName,
              status: response.status,
              rawText,
              parseErr,
            });
          }

          if (!response.ok || !result.success) {
            const detailedError =
              result.error ||
              result.details ||
              `Gagal mengunggah foto (HTTP ${response.status})`;
            console.error('Upload failed (Drive / Supabase):', {
              fileName: nextItem.fileName,
              guestId: nextItem.guestId,
              status: response.status,
              error: result.error,
              details: result.details,
              data: result.data,
            });
            throw new Error(detailedError);
          }

          const webViewLink = result.data?.webViewLink;
          syncQueue((prev) =>
            prev.map((item) =>
              item.id === nextItem.id
                ? { ...item, status: 'success', webViewLink, error: undefined }
                : item
            )
          );

          if (onUploadSuccessRef.current && result.data?.webViewLink && result.data?.id) {
            onUploadSuccessRef.current({
              webViewLink: result.data.webViewLink,
              id: result.data.id,
            });
          }
        } catch (err: unknown) {
          console.error('Background upload error:', {
            fileName: nextItem.fileName,
            guestId: nextItem.guestId,
            error: err,
          });
          const errorMessage =
            err instanceof Error ? err.message : 'Koneksi gagal saat mengunggah foto.';
          syncQueue((prev) =>
            prev.map((item) =>
              item.id === nextItem.id
                ? { ...item, status: 'failed', error: errorMessage }
                : item
            )
          );
        }
      }
    } finally {
      isProcessingQueueRef.current = false;
      if (queueRef.current.some((item) => item.status === 'pending')) {
        void processQueue();
      }
    }
  }, [syncQueue]);

  /**
   * Enqueue captured Blob into FIFO upload queue without blocking UI
   */
  const enqueueUpload = useCallback(
    (blob: Blob) => {
      const safeGuest = guestId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'guest';
      const item: UploadQueueItem = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        blob,
        fileName: `disposable_${safeGuest}_${Date.now()}.jpg`,
        guestId,
        status: 'pending',
      };

      syncQueue((prev) => [...prev, item]);
      void processQueue();
    },
    [guestId, processQueue, syncQueue]
  );

  /**
   * Retry all failed uploads using their stored Blobs
   */
  const handleRetryFailed = () => {
    syncQueue((prev) =>
      prev.map((item) =>
        item.status === 'failed' ? { ...item, status: 'pending', error: undefined } : item
      )
    );
    void processQueue();
  };

  /**
   * Capture photo:
   * 1. Crop to selected Aspect Ratio (1:1, 4:3, 16:9)
   * 2. Incorporate Zoom level (software crop fallback if native zoom is unsupported)
   * 3. Downscale canvas to max 1920px for high speed
   * 4. Draw Javanese watermark: "Adli & Rima - 16 Jan 2027" (regular weight, crisp thin shadow)
   * 5. Single JPEG 0.8 Blob encode -> preview via ObjectURL + enqueue background upload
   */
  const handleCapturePhoto = async () => {
    if (!videoRef.current || isCapturing) return;

    const video = videoRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError({
        type: 'generic',
        title: 'Kamera Belum Siap',
        description: 'Tunggu sejenak hingga frame video kamera tampil penuh.',
        solution: 'Tekan tombol shutter kembali dalam beberapa detik.',
      });
      return;
    }

    setIsCapturing(true);
    setCaptureError(null);

    // Trigger subtle 150ms white viewfinder flash
    if (flashTimeoutRef.current) {
      clearTimeout(flashTimeoutRef.current);
    }
    setFlashKey((prev) => prev + 1);
    setFlashActive(true);
    flashTimeoutRef.current = setTimeout(() => {
      setFlashActive(false);
      flashTimeoutRef.current = null;
    }, 150);

    try {
      const videoWidth = video.videoWidth;
      const videoHeight = video.videoHeight;
      const targetRatio = getAspectRatioValue(aspectRatio);

      // Determine source crop box for selected aspect ratio (fit object-cover)
      let srcWidth = videoWidth;
      let srcHeight = videoHeight;
      const currentRatio = videoWidth / videoHeight;

      if (currentRatio > targetRatio) {
        // Video is wider than target ratio: crop horizontally
        srcWidth = Math.round(videoHeight * targetRatio);
      } else {
        // Video is taller than target ratio: crop vertically
        srcHeight = Math.round(videoWidth / targetRatio);
      }

      // If native zoom is not available and user zoomed in, apply software zoom crop
      if (!hasNativeZoom && zoom > 1.0) {
        srcWidth = Math.round(srcWidth / zoom);
        srcHeight = Math.round(srcHeight / zoom);
      }

      const srcX = Math.round((videoWidth - srcWidth) / 2);
      const srcY = Math.round((videoHeight - srcHeight) / 2);

      // Max 1920px speed optimization
      const MAX_DIMENSION = 1920;
      let outWidth = srcWidth;
      let outHeight = srcHeight;

      if (outWidth > MAX_DIMENSION || outHeight > MAX_DIMENSION) {
        if (outWidth >= outHeight) {
          outHeight = Math.round((outHeight * MAX_DIMENSION) / outWidth);
          outWidth = MAX_DIMENSION;
        } else {
          outWidth = Math.round((outWidth * MAX_DIMENSION) / outHeight);
          outHeight = MAX_DIMENSION;
        }
      }

      // Prepare canvas
      const canvas = canvasRef.current || document.createElement('canvas');
      canvas.width = outWidth;
      canvas.height = outHeight;
      const ctx = canvas.getContext('2d');

      if (!ctx) {
        throw new Error('Gagal menginisialisasi 2D Canvas context');
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Draw cropped video frame (horizontal mirror flip for selfie mode)
      if (facingMode === 'user') {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(
          video,
          srcX,
          srcY,
          srcWidth,
          srcHeight,
          0,
          0,
          canvas.width,
          canvas.height
        );
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      } else {
        ctx.drawImage(
          video,
          srcX,
          srcY,
          srcWidth,
          srcHeight,
          0,
          0,
          canvas.width,
          canvas.height
        );
      }

      // Ensure Javanese fonts (regular 400 weight) are loaded before drawing
      try {
        await document.fonts.load('400 24px "Noto Sans Javanese"');
        await document.fonts.load('400 24px "Marcellus"');
      } catch (fontErr) {
        console.warn('Font load notice:', fontErr);
      }

      // Render crisp, thin Javanese watermark proportionally (~27% of canvas width)
      const width = canvas.width;
      const height = canvas.height;
      const margin = Math.round(width * 0.04);

      const watermarkText = `${weddingTitle} - ${weddingDate}`;
      const javaneseText = 'ꦥꦮꦶꦮꦲꦤ꧀';

      // Measure text at reference size to scale proportionally to ~27% of canvas width
      const refSize = 100;
      ctx.font = `400 ${refSize}px "Marcellus", "Noto Sans Javanese", serif`;
      const refTextWidth = ctx.measureText(watermarkText).width || refSize * 12;
      const targetWatermarkWidth = width * 0.27;
      const baseFontSize = Math.min(
        width * 0.025,
        (targetWatermarkWidth / refTextWidth) * refSize
      );
      const javaneseFontSize = baseFontSize * 1.15;

      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#F5BA42';

      // Subtle dark drop shadow for legibility on bright backgrounds (no heavy orange glow)
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = Math.max(1, Math.round(width * 0.002));
      ctx.shadowOffsetX = Math.max(1, Math.round(width * 0.001));
      ctx.shadowOffsetY = Math.max(1, Math.round(width * 0.001));

      // Aksara Jawa header: ꦥꦮꦶꦮꦲꦤ꧀ (regular weight, crisp)
      ctx.font = `400 ${javaneseFontSize.toFixed(2)}px "Noto Sans Javanese", serif`;
      ctx.fillText(javaneseText, width - margin, height - margin - baseFontSize * 1.28);

      // Watermark Text: "Adli & Rima - 16 Jan 2027" (regular weight, sharp)
      ctx.font = `400 ${baseFontSize.toFixed(2)}px "Marcellus", "Noto Sans Javanese", serif`;
      ctx.fillText(watermarkText, width - margin, height - margin);

      ctx.restore();

      // Single encode: extract Blob as JPEG 0.8 and show corner thumbnail via ObjectURL
      const blob: Blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error('Gagal mengekstrak Blob dari canvas'));
          },
          'image/jpeg',
          0.8
        );
      });

      const thumbUrl = URL.createObjectURL(blob);
      showThumbnailWithCleanup(thumbUrl);

      // Enqueue upload in the background (non-blocking)
      enqueueUpload(blob);

      setShotCount((prev) => prev + 1);
    } catch (err: unknown) {
      console.error('Capture error:', err);
      const errorMessage =
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses foto.';
      setCaptureError(errorMessage);
    } finally {
      setIsCapturing(false);
    }
  };

  // Derived upload queue metrics for non-intrusive status indicator
  const totalUploads = uploadQueue.length;
  const inFlightUploads = uploadQueue.filter(
    (item) => item.status === 'pending' || item.status === 'uploading'
  ).length;
  const successUploads = uploadQueue.filter((item) => item.status === 'success');
  const failedUploads = uploadQueue.filter((item) => item.status === 'failed');
  const latestSuccessLink =
    successUploads.length > 0 ? successUploads[successUploads.length - 1].webViewLink : undefined;

  /**
   * Dynamic Aspect Ratio CSS class for Viewfinder
   */
  const getViewfinderAspectClass = () => {
    switch (aspectRatio) {
      case '1:1':
        return 'aspect-square';
      case '4:3':
        return 'aspect-[3/4]'; // Classic portrait frame
      case '16:9':
        return 'aspect-[9/16]'; // Modern vertical story
      default:
        return 'aspect-[3/4]';
    }
  };

  return (
    <div className="relative mx-auto flex w-full max-w-md flex-col items-center select-none">
      <canvas ref={canvasRef} className="hidden" />

      {/* Retro Disposable Camera Housing - Dark Slate Blue UI Theme */}
      <div className="w-full rounded-3xl bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 border-4 border-amber-500/30 p-4 shadow-[0_10px_40px_rgba(15,23,42,0.9)] backdrop-blur-md relative overflow-hidden">
        {/* Vintage Top Bar: Title & Exposure Counter */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
          <div className="flex items-center space-x-2">
            <span className="inline-block h-3 w-3 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(245,186,66,0.8)] animate-pulse" />
            <span className="font-serif text-sm tracking-widest text-amber-200 uppercase font-medium">
              Kamera Pawiwahan
            </span>
          </div>

          <div className="flex items-center space-x-2 bg-slate-950/90 px-3 py-1 rounded-md border border-amber-500/30 shadow-inner">
            <span className="text-[10px] tracking-wider text-amber-400/90 font-mono">FRAME</span>
            <span className="text-sm font-bold font-mono text-amber-300">
              {String(shotCount).padStart(2, '0')}
            </span>
          </div>
        </div>

        {/* Aspect Ratio & Camera Setting Toolbar */}
        <div className="flex items-center justify-between bg-slate-950/70 border border-slate-800/80 rounded-xl px-3 py-1.5 mb-3 text-xs">
          <div className="flex items-center space-x-1.5">
            <span className="text-[10px] text-slate-400 uppercase font-mono mr-1">Rasio:</span>
            {(['1:1', '4:3', '16:9'] as AspectRatioType[]).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => handleAspectRatioChange(ratio)}
                disabled={isCapturing}
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-mono transition-all ${
                  aspectRatio === ratio
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-[0_0_10px_rgba(245,186,66,0.4)]'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {ratio}
              </button>
            ))}
          </div>

          {/* Facing Mode Pill */}
          <div className="flex items-center space-x-1 text-[10px] text-slate-400 font-mono">
            <span>LENSA:</span>
            <span className="text-amber-300 font-semibold uppercase">
              {facingMode === 'environment' ? 'BELAKANG' : 'DEPAN'}
            </span>
          </div>
        </div>

        {/* Viewfinder Screen */}
        <div
          className={`relative w-full overflow-hidden rounded-2xl bg-slate-950 border-2 border-slate-800 shadow-inner transition-all duration-300 ${getViewfinderAspectClass()}`}
        >
          {/* Live Video Preview (always visible, never blocked by captured preview) */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              transform: `${facingMode === 'user' ? 'scaleX(-1)' : ''} ${
                !hasNativeZoom && zoom > 1.0 ? `scale(${zoom})` : ''
              }`,
              transformOrigin: 'center center',
            }}
            className="h-full w-full object-cover transition-transform duration-150"
          />

          {/* Subtle 150ms White Viewfinder Shutter Flash */}
          {flashActive && (
            <div
              key={flashKey}
              className="pointer-events-none absolute inset-0 z-20 bg-white flash-active"
            />
          )}

          {/* Small Corner Thumbnail of Last Captured Photo (~1.8s, non-blocking) */}
          {recentThumbUrl && (
            <div
              className={`pointer-events-none absolute bottom-[4%] left-[4%] z-20 w-14 overflow-hidden rounded-lg border border-amber-400/75 bg-slate-950 shadow-lg transition-opacity duration-200 ${getViewfinderAspectClass()}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={recentThumbUrl}
                alt="Thumbnail foto terakhir"
                className="h-full w-full object-cover"
              />
            </div>
          )}

          {/* Viewfinder Guidelines & Watermark Live Simulation */}
          <div
            className="pointer-events-none absolute inset-0 z-10"
            style={{ containerType: 'inline-size' }}
          >
            {/* Corner framing guides */}
            <div className="absolute inset-0 flex flex-col justify-between p-[2.5%]">
              <div className="flex justify-between">
                <span className="h-4 w-4 border-t-2 border-l-2 border-amber-400/60" />
                <span className="h-4 w-4 border-t-2 border-r-2 border-amber-400/60" />
              </div>

              <div className="flex justify-between">
                <span className="h-4 w-4 border-b-2 border-l-2 border-amber-400/60" />
                <span className="h-4 w-4 border-b-2 border-r-2 border-amber-400/60" />
              </div>
            </div>

            {/* Live Watermark Simulation Guide (synced 4% width-based padding & ~27% width) */}
            <div className="absolute inset-0 flex items-end justify-end p-[4%]">
              <div className="text-right opacity-85 select-none">
                <p
                  className="font-normal text-[#F5BA42] [text-shadow:1px_1px_2px_rgba(0,0,0,0.55)]"
                  style={{
                    fontFamily: '"Noto Sans Javanese", serif',
                    fontSize: '2.5cqw',
                    lineHeight: 1.2,
                  }}
                >
                  ꦥꦮꦶꦮꦲꦤ꧀
                </p>
                <p
                  className="font-normal text-[#F5BA42] [text-shadow:1px_1px_2px_rgba(0,0,0,0.55)]"
                  style={{
                    fontFamily: '"Marcellus", "Noto Sans Javanese", serif',
                    fontSize: '2.16cqw',
                    lineHeight: 1.25,
                  }}
                >
                  {weddingTitle} - {weddingDate}
                </p>
              </div>
            </div>
          </div>

          {/* Loading Indicator */}
          {isInitializing && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-4 text-center z-30">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-400 border-t-transparent shadow-[0_0_10px_rgba(245,186,66,0.5)]" />
              <p className="mt-3 text-xs tracking-wider text-amber-200">
                Menghubungkan Lensa Kamera...
              </p>
            </div>
          )}

          {/* Detailed Diagnostic Camera Error Card */}
          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 p-5 text-center z-40 overflow-y-auto">
              <div className="p-3 bg-rose-500/10 rounded-full border border-rose-500/30 mb-3">
                {cameraError.type === 'permission' ? (
                  <ShieldAlert className="h-8 w-8 text-rose-400" />
                ) : (
                  <AlertCircle className="h-8 w-8 text-rose-400" />
                )}
              </div>
              <h4 className="text-sm font-semibold text-rose-200">{cameraError.title}</h4>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed px-2">
                {cameraError.description}
              </p>
              <div className="mt-3 rounded-lg bg-slate-900/90 border border-amber-500/30 p-2.5 text-[11px] text-amber-300 text-left">
                <span className="font-semibold block text-amber-200 mb-0.5">Saran Solusi:</span>
                {cameraError.solution}
              </div>
              <button
                type="button"
                onClick={() => startCamera(facingMode, aspectRatio)}
                className="mt-4 rounded-xl bg-amber-600 hover:bg-amber-500 px-5 py-2 text-xs font-semibold text-white shadow-lg transition-colors"
              >
                Coba Lagi
              </button>
            </div>
          )}
        </div>

        {/* Zoom Slider Control UI */}
        <div className="mt-3 flex items-center justify-between bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs">
          <button
            type="button"
            onClick={() => handleZoomChange(zoom - 0.2)}
            disabled={zoom <= minZoom || isCapturing}
            className="p-1 rounded text-slate-400 hover:text-amber-300 disabled:opacity-40"
            aria-label="Zoom Out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>

          <div className="flex-1 mx-3 flex items-center gap-2">
            <input
              type="range"
              min={minZoom}
              max={maxZoom}
              step={0.1}
              value={zoom}
              onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
              disabled={isCapturing}
              className="w-full accent-amber-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <span className="font-mono text-[11px] font-bold text-amber-300 w-9 text-right">
              {zoom.toFixed(1)}x
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleZoomChange(zoom + 0.2)}
            disabled={zoom >= maxZoom || isCapturing}
            className="p-1 rounded text-slate-400 hover:text-amber-300 disabled:opacity-40"
            aria-label="Zoom In"
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          {/* Quick 1x / 2x shortcuts */}
          <div className="flex gap-1 ml-2 pl-2 border-l border-slate-800">
            <button
              type="button"
              onClick={() => handleZoomChange(1.0)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                zoom === 1.0
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              1x
            </button>
            <button
              type="button"
              onClick={() => handleZoomChange(2.0)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                zoom === 2.0
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              2x
            </button>
          </div>
        </div>

        {/* Compact Non-Intrusive Background Upload Status Indicator */}
        {captureError && (
          <div className="mt-2.5 flex items-center justify-between rounded-xl px-3 py-2 text-[11px] bg-rose-950/40 border border-rose-500/40 text-rose-300">
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
              <span className="truncate">{captureError}</span>
            </div>
            <button
              type="button"
              onClick={() => setCaptureError(null)}
              className="ml-2 shrink-0 text-[10px] text-rose-200 hover:underline"
            >
              Tutup
            </button>
          </div>
        )}

        {totalUploads > 0 && (
          <div
            className={`mt-2.5 flex items-center justify-between rounded-xl px-3 py-2 text-[11px] border ${
              failedUploads.length > 0 && inFlightUploads === 0
                ? 'bg-slate-950/80 border-rose-500/40 text-rose-300'
                : inFlightUploads > 0
                ? 'bg-slate-950/80 border-amber-500/30 text-amber-200'
                : 'bg-slate-950/80 border-emerald-500/30 text-emerald-300'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {inFlightUploads > 0 ? (
                <Loader2 className="h-3.5 w-3.5 text-amber-400 animate-spin shrink-0" />
              ) : failedUploads.length > 0 ? (
                <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              )}

              <span className="truncate font-mono">
                {inFlightUploads > 0 ? (
                  <>
                    Mengirim {inFlightUploads} foto...
                    {successUploads.length > 0 ? ` (${successUploads.length}/${totalUploads})` : ''}
                    {failedUploads.length > 0 ? ` • ${failedUploads.length} gagal` : ''}
                  </>
                ) : failedUploads.length > 0 ? (
                  <>
                    {failedUploads.length} gagal
                    {successUploads.length > 0 ? ` (${successUploads.length}/${totalUploads} terkirim)` : ''}
                  </>
                ) : (
                  `Terkirim (${successUploads.length}/${totalUploads})`
                )}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-2">
              {failedUploads.length > 0 && (
                <button
                  type="button"
                  onClick={handleRetryFailed}
                  className="rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 px-2 py-0.5 text-[10px] font-medium text-rose-200 transition-colors"
                >
                  Coba lagi
                </button>
              )}
              {inFlightUploads === 0 && failedUploads.length === 0 && latestSuccessLink && (
                <a
                  href={latestSuccessLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[10px] underline text-amber-300 hover:text-amber-200"
                >
                  Lihat Drive &rarr;
                </a>
              )}
            </div>
          </div>
        )}

        {/* Physical Camera Controls Bar */}
        <div className="mt-4 flex items-center justify-around px-2">
          {/* Flip / Switch Camera Button */}
          <button
            type="button"
            onClick={handleToggleCamera}
            disabled={isCapturing}
            aria-label="Ganti Kamera"
            className="group flex flex-col items-center justify-center p-3 rounded-full bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition-all active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className="h-5 w-5 transition-transform group-hover:rotate-180 duration-500 text-slate-300" />
            <span className="text-[9px] text-slate-400 mt-1 uppercase tracking-wider font-mono">
              {facingMode === 'environment' ? 'Depan' : 'Belakang'}
            </span>
          </button>

          {/* Shutter Button (Glowing Amber/Gold Raised Ring) */}
          <div className="relative">
            <div className="absolute -inset-2 rounded-full bg-amber-500/25 blur-md pointer-events-none" />
            <button
              type="button"
              onClick={handleCapturePhoto}
              disabled={isCapturing || isInitializing || !!cameraError}
              aria-label="Ambil Foto"
              className="relative flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-tr from-amber-600 via-amber-500 to-yellow-400 p-1.5 shadow-[0_0_20px_rgba(245,186,66,0.4)] active:scale-90 transition-transform disabled:opacity-50 disabled:active:scale-100"
            >
              <div className="flex h-full w-full items-center justify-center rounded-full border-2 border-white/60 bg-amber-500 hover:bg-amber-400 shadow-inner">
                <Camera className="h-8 w-8 text-slate-950" />
              </div>
            </button>
          </div>

          {/* Guest Badge Indicator */}
          <div className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-950/80 border border-slate-800 min-w-[70px]">
            <Sparkles className="h-4 w-4 text-amber-400" />
            <span className="text-[10px] text-slate-400 mt-1 font-mono">ID TAMU</span>
            <span className="text-xs font-semibold text-amber-300 truncate max-w-[75px]">
              {guestId}
            </span>
          </div>
        </div>

        {/* Vintage Bottom Text Details */}
        <div className="mt-4 pt-2 border-t border-slate-800 text-center">
          <p className="text-[10px] tracking-widest text-slate-400 uppercase font-mono">
            {aspectRatio} • Zoom {zoom.toFixed(1)}x • Adli &amp; Rima
          </p>
        </div>
      </div>
    </div>
  );
}
