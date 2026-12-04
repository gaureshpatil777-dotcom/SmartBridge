import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { Modal, ModalityIcon, StatusBadge } from '../components/ForensicBadges';
import { AIObservation } from '../types/forensic';
import {
  computeBufferSha256,
  computeTextSha256,
  formatBytes,
  formatTimecode,
} from '../utils/crypto';
import { createForensicAudioWavUrl } from '../utils/audioGen';
import { SEED_EVIDENCE } from '../data/seedData';

export const EvidenceAnalysisScreen: React.FC = () => {
  const {
    evidence,
    observations,
    selectedEvidenceId,
    setSelectedEvidenceId,
    currentUser,
    verifyObservation,
    rejectObservation,
    analysisStage,
    runAiAnalysisOnEvidence,
    settings,
    navigate,
    formatTs,
    pushToast,
  } = useApp();

  const item = evidence.find((e) => e.id === selectedEvidenceId) || evidence[0];
  const itemObs = useMemo(
    () => (item ? observations.filter((o) => o.evidenceId === item.id) : []),
    [observations, item],
  );

  const [showOverlays, setShowOverlays] = useState(settings.enableVisualOverlaysByDefault);
  const [obsFilter, setObsFilter] = useState<'All' | 'Pending Review' | 'Verified' | 'Rejected'>('All');
  const [respectThreshold, setRespectThreshold] = useState(false);
  const [selectedObsId, setSelectedObsId] = useState<string | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 2>(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const [focusPrompt, setFocusPrompt] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');

  const [verifyingHash, setVerifyingHash] = useState(false);
  const [integrityStatus, setIntegrityStatus] = useState<{
    state: 'matched' | 'mismatch' | 'demo';
    computedHash: string;
  } | null>(null);

  // Reject Modal
  const [rejectTarget, setRejectTarget] = useState<AIObservation | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const duration = mediaDuration || item?.durationSeconds || 30;

  useEffect(() => {
    setSelectedObsId(null);
    setIsPlaying(false);
    setCurrentTime(item?.id === 'EV-9041' ? 14.2 : 0);
    setMediaDuration(null);
    setAnalysisError('');
    setIntegrityStatus(null);
    setZoomed(false);
  }, [item?.id]);

  useEffect(() => {
    setShowOverlays(settings.enableVisualOverlaysByDefault);
  }, [settings.enableVisualOverlaysByDefault]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackSpeed;
    if (videoRef.current) videoRef.current.playbackRate = playbackSpeed;
  }, [playbackSpeed, item?.id]);

  useEffect(() => {
    if (item?.modality === 'Audio' && !item.previewUrl) {
      const url = createForensicAudioWavUrl(item.durationSeconds || 24);
      setAudioUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setAudioUrl(null);
    return undefined;
  }, [item?.id, item?.modality, item?.previewUrl, item?.durationSeconds]);

  useEffect(() => {
    const isSimulatedPlayback =
      item?.modality === 'CCTV Video' && !(item?.previewUrl && item.mimeType.startsWith('video/'));
    if (!isPlaying || !isSimulatedPlayback) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setCurrentTime((t) => (t + 0.25 * playbackSpeed >= duration ? 0 : t + 0.25 * playbackSpeed));
    }, 250);
    return () => window.clearInterval(timer);
  }, [isPlaying, playbackSpeed, duration, item?.modality, item?.previewUrl, item?.mimeType]);

  if (!item) {
    return <div className="p-8 text-center text-sm">No evidence exhibits available.</div>;
  }

  const filteredObs = itemObs.filter((o) => {
    if (obsFilter !== 'All' && o.status !== obsFilter) return false;
    if (respectThreshold && o.confidence < settings.defaultAiConfidenceThreshold) return false;
    return true;
  });

  const belowThresholdCount = itemObs.filter(
    (o) => o.confidence < settings.defaultAiConfidenceThreshold,
  ).length;

  const togglePlay = () => {
    if (audioRef.current) {
      if (audioRef.current.paused) {
        audioRef.current.playbackRate = playbackSpeed;
        void audioRef.current.play();
        setIsPlaying(true);
      } else {
        audioRef.current.pause();
        setIsPlaying(false);
      }
      return;
    }
    if (videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current.playbackRate = playbackSpeed;
        void videoRef.current.play();
        setIsPlaying(true);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
      return;
    }
    setIsPlaying((p) => !p);
  };

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(duration, sec));
    setCurrentTime(clamped);
    if (audioRef.current) audioRef.current.currentTime = clamped;
    if (videoRef.current) videoRef.current.currentTime = clamped;
  };

  const handleRunAnalysis = async () => {
    setAnalyzing(true);
    setAnalysisError('');
    try {
      await runAiAnalysisOnEvidence(item.id, focusPrompt.trim() || undefined);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Multimodal analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || !rejectReason.trim()) return;
    await rejectObservation(rejectTarget.id, rejectReason.trim());
    setRejectTarget(null);
    setRejectReason('');
  };

  const handleVerifyIntegrity = async () => {
    setVerifyingHash(true);
    try {
      let computedHash = '';
      if (item.previewUrl) {
        const res = await fetch(item.previewUrl);
        const buf = await res.arrayBuffer();
        computedHash = await computeBufferSha256(buf);
      } else if (item.textContent !== undefined) {
        computedHash = await computeTextSha256(item.textContent);
      } else if (item.transcript !== undefined) {
        computedHash = await computeTextSha256(item.transcript);
      } else {
        pushToast({ title: 'No raw payload stored for hashing', variant: 'warning' });
        return;
      }

      const isSeedDemo = SEED_EVIDENCE.some((s) => s.id === item.id && s.sha256 === item.sha256);
      if (computedHash === item.sha256) {
        setIntegrityStatus({ state: 'matched', computedHash });
        pushToast({
          title: 'SHA-256 Integrity Verified',
          description: `Digest matches vault record (${computedHash.slice(0, 16)}...).`,
          variant: 'success',
        });
      } else if (isSeedDemo) {
        setIntegrityStatus({ state: 'demo', computedHash });
        pushToast({
          title: 'Demo Seed Exhibit Inspected',
          description: `Live asset SHA-256: ${computedHash.slice(0, 16)}... (Seed record uses placeholder demo digest).`,
          variant: 'info',
        });
      } else {
        setIntegrityStatus({ state: 'mismatch', computedHash });
        pushToast({
          title: 'INTEGRITY HASH MISMATCH',
          description: `Expected ${item.sha256.slice(0, 12)}..., got ${computedHash.slice(0, 12)}...`,
          variant: 'error',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Integrity Verification Failed',
        description: err instanceof Error ? err.message : 'Unable to hash asset.',
        variant: 'error',
      });
    } finally {
      setVerifyingHash(false);
    }
  };

  const isRealVideo = Boolean(item.previewUrl && item.mimeType.startsWith('video/'));
  const isPdf = Boolean(item.previewUrl && item.mimeType === 'application/pdf');
  const isVisualFrame = Boolean(
    item.previewUrl &&
      !isRealVideo &&
      !isPdf &&
      (item.mimeType.startsWith('image/') || item.modality === 'CCTV Video'),
  );
  const hasTemporalPlayback = isRealVideo || item.modality === 'CCTV Video' || item.modality === 'Audio';

  const renderBoundingBoxes = () => {
    if (!showOverlays) return null;
    const boxes = itemObs.filter((o) => {
      if (!o.bbox) return false;
      if (isRealVideo && o.timestampOffsetSeconds > 0 && selectedObsId !== o.id) {
        return Math.abs(o.timestampOffsetSeconds - currentTime) <= 2.5;
      }
      return true;
    });
    return boxes.map((obs) => {
      const b = obs.bbox!;
      const top = `${b.ymin / 10}%`;
      const left = `${b.xmin / 10}%`;
      const height = `${(b.ymax - b.ymin) / 10}%`;
      const width = `${(b.xmax - b.xmin) / 10}%`;
      const isSelected = selectedObsId === obs.id;
      const labelNearTop = b.ymin < 75;
      const colorClass =
        obs.status === 'Verified'
          ? 'border-status-verified bg-status-verified/10'
          : obs.status === 'Rejected'
          ? 'border-status-critical/70 bg-status-critical/5 border-dashed'
          : 'border-status-pending bg-status-pending/10';
      const labelBg =
        obs.status === 'Verified'
          ? 'bg-status-verified text-slate-950'
          : obs.status === 'Rejected'
          ? 'bg-status-critical text-white'
          : 'bg-status-pending text-slate-950';

      return (
        <button
          key={obs.id}
          type="button"
          onClick={() => {
            setSelectedObsId(obs.id);
            if (obs.timestampOffsetSeconds > 0) seekTo(obs.timestampOffsetSeconds);
          }}
          style={{ top, left, width, height }}
          className={`absolute border-2 transition-all cursor-pointer ${colorClass} ${
            isSelected ? 'ring-2 ring-white' : ''
          }`}
        >
          <span
            className={`absolute left-0 px-1.5 py-0.5 text-[10px] font-mono font-bold whitespace-nowrap ${
              labelNearTop ? 'top-0 rounded-b' : '-top-5 rounded-t'
            } ${labelBg}`}
          >
            {obs.id} · {Math.round(obs.confidence * 100)}%
          </span>
        </button>
      );
    });
  };

  return (
    <div className="space-y-4">
      {/* Top Exhibit Selector & Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => navigate('evidence', { caseId: item.caseId })}
            className="text-slate-500 hover:text-electric-blue flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Evidence Library
          </button>
          <span className="text-slate-400">/</span>
          <select
            value={item.id}
            onChange={(e) => setSelectedEvidenceId(e.target.value)}
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant font-mono text-xs font-semibold"
          >
            {evidence.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.id} [{ev.caseId}] — {ev.fileName}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={item.status} />
          <span className="px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/30 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px]">
              {item.readOnlyLocked ? 'lock' : 'lock_open'}
            </span>
            {item.readOnlyLocked ? 'WORM READ-ONLY' : 'VAULT UNLOCKED'}
          </span>
        </div>
      </div>

      {/* 55% / 45% Forensic Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left 55% (7 cols on 12-col grid): Evidence Media Viewer */}
        <div className="xl:col-span-7 rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden flex flex-col">
          {/* Viewer Toolbar */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-outline-variant/50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ModalityIcon modality={item.modality} className="text-[19px] text-forensic-cyan" />
              <div>
                <div className="text-xs font-bold">{item.fileName}</div>
                <div className="text-[11px] font-mono text-slate-400">
                  {item.caseId} · {item.sourceDevice}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isVisualFrame && !isRealVideo && (
                <button
                  type="button"
                  onClick={() => setZoomed((z) => !z)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1 ${
                    zoomed
                      ? 'bg-electric-blue/15 text-electric-blue border-electric-blue/40'
                      : 'border-slate-200 dark:border-outline-variant text-slate-500'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">
                    {zoomed ? 'zoom_out' : 'zoom_in'}
                  </span>
                  {zoomed ? '1.0x Fit' : '1.5x Zoom'}
                </button>
              )}
              {(isVisualFrame || isRealVideo) && (
                <button
                  type="button"
                  onClick={() => setShowOverlays((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                    showOverlays
                      ? 'bg-forensic-cyan/15 text-cyan-700 dark:text-cyan-300 border-forensic-cyan/40'
                      : 'border-slate-200 dark:border-outline-variant text-slate-500'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]">select_all</span>
                  {showOverlays ? 'Detections Visible' : 'Detections Hidden'}
                </button>
              )}
            </div>
          </div>

          {/* Media Canvas */}
          <div className="relative bg-[#060b16] min-h-[340px] flex items-center justify-center overflow-auto">
            {isRealVideo && item.previewUrl ? (
              <div className="relative inline-block max-w-full">
                <video
                  ref={videoRef}
                  src={item.previewUrl}
                  controls
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) setMediaDuration(d);
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  className="block max-w-full max-h-[430px] w-auto h-auto"
                />
                {renderBoundingBoxes()}
              </div>
            ) : isVisualFrame && item.previewUrl ? (
              <div
                className={`relative inline-block max-w-full transition-transform duration-200 origin-center ${
                  zoomed ? 'scale-150 my-14' : ''
                }`}
              >
                <img
                  src={item.previewUrl}
                  alt={item.fileName}
                  className="block max-w-full max-h-[430px] w-auto h-auto select-none"
                />
                {renderBoundingBoxes()}

                {/* Frame Telemetry HUD */}
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-black/75 border border-white/15 font-mono text-[10px] text-cyan-300 tabular-nums pointer-events-none">
                  {item.modality === 'CCTV Video'
                    ? `CAM-FEED · TC ${formatTimecode(currentTime)} · ${item.id}`
                    : `STILL EXHIBIT · ${item.id}`}
                </div>
              </div>
            ) : isPdf && item.previewUrl ? (
              <div className="w-full p-4 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-mono text-forensic-cyan">
                  <span>PDF DOCUMENT VIEWER (READ-ONLY)</span>
                  <a
                    href={item.previewUrl}
                    download={item.fileName}
                    className="px-2.5 py-1 rounded bg-electric-blue text-white font-sans font-semibold hover:bg-blue-700"
                  >
                    Download Original PDF
                  </a>
                </div>
                <iframe
                  src={item.previewUrl}
                  title={item.fileName}
                  className="w-full h-[400px] rounded-lg border border-outline-variant/40 bg-white"
                />
              </div>
            ) : item.modality === 'Audio' ? (
              <div className="w-full p-6 space-y-5 text-white">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-mono text-forensic-cyan">
                    ACOUSTIC SPECTRUM &amp; DISPATCH TRANSCRIPT
                  </div>
                  <div className="font-mono text-xs tabular-nums">
                    {formatTimecode(currentTime)} / {formatTimecode(duration)}
                  </div>
                </div>
                {/* Interactive Waveform Strip */}
                <div className="h-24 flex items-end gap-1 px-2 py-3 rounded-lg bg-[#0d162a] border border-outline-variant/40">
                  {Array.from({ length: 48 }).map((_, idx) => {
                    const pct = (idx / 48) * duration;
                    const active = pct <= currentTime;
                    const amp = 22 + ((Math.sin(idx * 1.7) + 1) * 32 + (idx % 5) * 6);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => seekTo(pct)}
                        style={{ height: `${Math.min(100, amp)}%` }}
                        className={`flex-1 rounded-sm transition-colors ${
                          active ? 'bg-forensic-cyan' : 'bg-slate-600/60 hover:bg-slate-500'
                        }`}
                        title={`Seek to ${formatTimecode(pct)}`}
                      />
                    );
                  })}
                </div>
                <audio
                  ref={audioRef}
                  src={item.previewUrl || audioUrl || undefined}
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) setMediaDuration(d);
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onEnded={() => setIsPlaying(false)}
                  controls
                  className="w-full"
                />
                {item.transcript && (
                  <pre className="p-3 rounded-lg bg-black/40 border border-white/10 font-mono text-[11px] text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {item.transcript}
                  </pre>
                )}
              </div>
            ) : (
              <div className="w-full p-5">
                <div className="text-[11px] font-mono text-forensic-cyan mb-2">
                  RAW HEX / STRUCTURED LOG INSPECTOR (READ-ONLY)
                </div>
                <pre className="p-4 rounded-lg bg-[#0a1020] border border-outline-variant/50 font-mono text-[11px] text-emerald-300 whitespace-pre-wrap max-h-[360px] overflow-y-auto leading-relaxed">
                  {item.textContent || 'No textual content attached.'}
                </pre>
              </div>
            )}
          </div>

          {/* Scrubber & Playback Controls */}
          {hasTemporalPlayback && (
            <div className="px-4 py-3 border-t border-slate-200 dark:border-outline-variant/50 bg-slate-50 dark:bg-surface-container-low space-y-2">
              <div className="relative flex items-center gap-3">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="w-8 h-8 rounded-lg bg-electric-blue text-white flex items-center justify-center hover:bg-blue-700 shrink-0"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {isPlaying ? 'pause' : 'play_arrow'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(currentTime - 1)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-outline-variant text-[11px] font-mono"
                >
                  -1s
                </button>
                <input
                  type="range"
                  min={0}
                  max={duration}
                  step={0.1}
                  value={Math.min(currentTime, duration)}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="flex-1 accent-forensic-cyan"
                />
                <button
                  type="button"
                  onClick={() => seekTo(currentTime + 1)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-outline-variant text-[11px] font-mono"
                >
                  +1s
                </button>
                <div className="flex items-center gap-1">
                  {([0.5, 1, 2] as const).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setPlaybackSpeed(spd)}
                      className={`px-2 py-1 rounded text-[11px] font-mono font-semibold ${
                        playbackSpeed === spd
                          ? 'bg-electric-blue text-white'
                          : 'bg-slate-200 dark:bg-surface-container-high'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
              {/* Event Markers along timeline */}
              {itemObs.some((o) => o.timestampOffsetSeconds > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] uppercase text-slate-400">Markers:</span>
                  {itemObs
                    .filter((o) => o.timestampOffsetSeconds > 0)
                    .map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          seekTo(o.timestampOffsetSeconds);
                          setSelectedObsId(o.id);
                        }}
                        className="px-2 py-0.5 rounded bg-forensic-cyan/15 text-cyan-700 dark:text-cyan-300 font-mono text-[10px] hover:bg-forensic-cyan/25"
                      >
                        {formatTimecode(o.timestampOffsetSeconds)} · {o.id}
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Cryptographic Metadata & Integrity Verification Footer */}
          <div className="px-4 py-3 border-t border-slate-200 dark:border-outline-variant/50 text-[11px] space-y-2 text-slate-500 dark:text-on-surface-variant">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono break-all">
                SHA-256: <span className="text-emerald-600 dark:text-emerald-400">{item.sha256}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleVerifyIntegrity()}
                disabled={verifyingHash}
                className="px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold hover:bg-emerald-500/20 whitespace-nowrap shrink-0"
              >
                {verifyingHash ? 'Hashing...' : 'Verify SHA-256 Integrity'}
              </button>
            </div>
            {integrityStatus && (
              <div
                className={`p-2 rounded font-mono text-[10px] ${
                  integrityStatus.state === 'matched'
                    ? 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300'
                    : integrityStatus.state === 'demo'
                    ? 'bg-electric-blue/10 text-blue-700 dark:text-blue-300'
                    : 'bg-status-critical/15 text-red-700 dark:text-red-300'
                }`}
              >
                {integrityStatus.state === 'matched'
                  ? `INTEGRITY MATCH: ${integrityStatus.computedHash}`
                  : integrityStatus.state === 'demo'
                  ? `SEED DEMO ASSET · Live Digest: ${integrityStatus.computedHash}`
                  : `HASH MISMATCH WARNING · Computed: ${integrityStatus.computedHash}`}
              </div>
            )}
            <div className="font-mono tabular-nums">
              {formatBytes(item.fileSizeBytes)} · Captured {formatTs(item.capturedAt)}
            </div>
          </div>
        </div>

        {/* Right 45% (5 cols): AI Analysis & Human Verification Queue */}
        <div className="xl:col-span-5 space-y-4">
          {/* Multimodal AI Execution Panel */}
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-ai-violet">
                  auto_awesome
                </span>
                Multimodal AI Analysis
              </h2>
              <span className="text-[10px] font-mono text-slate-400">Human Verification Required</span>
            </div>

            {item.aiSummary && (
              <p className="text-xs text-slate-600 dark:text-on-surface-variant bg-slate-50 dark:bg-surface-container-high p-3 rounded-lg border border-slate-200 dark:border-outline-variant/40">
                {item.aiSummary}
              </p>
            )}

            {settings.requirePrivacyDisclosureBeforeAi && (
              <div className="text-[11px] text-amber-800 dark:text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
                Notice: Running analysis transmits this exhibit payload to the server-side Python/Flask pipeline (OpenCV, PyTorch, RT-DETR, BLIP, Whisper) and Groq LLM. Results are logged as Pending Review until verified by an investigator.
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={focusPrompt}
                onChange={(e) => setFocusPrompt(e.target.value)}
                placeholder="Optional focus (e.g., vehicles, badges, tamper signs)..."
                className="flex-1 px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              />
              <button
                type="button"
                onClick={() => void handleRunAnalysis()}
                disabled={analyzing}
                className="px-3.5 py-2 rounded-lg bg-ai-violet hover:bg-violet-700 text-white text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
              >
                {analyzing ? 'Analyzing...' : 'Run AI Analysis'}
              </button>
            </div>

            {analyzing && (
              <div className="p-2.5 rounded-lg bg-ai-violet/10 border border-ai-violet/30 text-xs text-ai-violet dark:text-violet-300 flex items-center gap-2">
                <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
                <span>{analysisStage || 'Running multimodal AI analysis...'}</span>
              </div>
            )}

            {analysisError && (
              <div className="p-2.5 rounded-lg bg-status-critical/15 border border-status-critical/40 text-xs text-red-700 dark:text-red-300">
                {analysisError}
              </div>
            )}
          </div>

          {/* Observations Review Panel */}
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-outline-variant/50 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold">AI Observations ({filteredObs.length})</h3>
                <div className="flex flex-wrap gap-1">
                  {(['All', 'Pending Review', 'Verified', 'Rejected'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setObsFilter(tab)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                        obsFilter === tab
                          ? 'bg-electric-blue text-white'
                          : 'bg-slate-100 dark:bg-surface-container-high text-slate-600 dark:text-on-surface-variant'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>
              {belowThresholdCount > 0 && (
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-outline">
                  <span>
                    {belowThresholdCount} below configured {Math.round(settings.defaultAiConfidenceThreshold * 100)}% threshold
                  </span>
                  <button
                    type="button"
                    onClick={() => setRespectThreshold((v) => !v)}
                    className={`px-2 py-0.5 rounded border font-semibold ${
                      respectThreshold
                        ? 'bg-ai-violet text-white border-ai-violet'
                        : 'border-slate-200 dark:border-outline-variant hover:border-ai-violet'
                    }`}
                  >
                    {respectThreshold ? 'Showing ≥ Threshold' : 'Filter ≥ Threshold'}
                  </button>
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-outline-variant/30 max-h-[540px] overflow-y-auto">
              {filteredObs.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No observations match this filter.
                </div>
              ) : (
                filteredObs.map((obs) => {
                  const pct = Math.round(obs.confidence * 100);
                  const selected = selectedObsId === obs.id;
                  return (
                    <div
                      key={obs.id}
                      onClick={() => {
                        setSelectedObsId(obs.id);
                        if (obs.timestampOffsetSeconds > 0) seekTo(obs.timestampOffsetSeconds);
                      }}
                      className={`p-4 space-y-2.5 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-electric-blue/5 dark:bg-electric-blue/10'
                          : 'hover:bg-slate-50 dark:hover:bg-surface-container-high'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-electric-blue">
                              {obs.id}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-outline">
                              {obs.category}
                            </span>
                          </div>
                          <div className="text-xs font-bold mt-0.5">{obs.label}</div>
                        </div>
                        <StatusBadge status={obs.status} />
                      </div>

                      <p className="text-xs text-slate-600 dark:text-on-surface-variant">
                        {obs.description}
                      </p>

                      {/* Confidence Bar */}
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] uppercase text-slate-400">Confidence</span>
                        <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-surface-container-highest overflow-hidden">
                          <div
                            style={{ width: `${pct}%` }}
                            className={`h-full rounded-full ${
                              pct >= 85
                                ? 'bg-status-verified'
                                : pct >= 60
                                ? 'bg-status-pending'
                                : 'bg-status-critical'
                            }`}
                          />
                        </div>
                        <span className="font-mono text-[11px] font-semibold tabular-nums">
                          {pct}%
                        </span>
                      </div>

                      {obs.status === 'Verified' && (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-status-verified/10 px-2.5 py-1.5 rounded">
                          Verified by {obs.verifiedBy} · {formatTs(obs.verifiedAt || '')}
                        </div>
                      )}

                      {obs.status === 'Rejected' && (
                        <div className="text-[11px] text-red-700 dark:text-red-300 bg-status-critical/10 px-2.5 py-1.5 rounded">
                          Rejected by {obs.rejectedBy}: {obs.rejectionReason} (Original AI output preserved)
                        </div>
                      )}

                      {obs.status === 'Pending Review' && currentUser.permissions.verifyObservations && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void verifyObservation(obs.id);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-status-verified text-white text-xs font-semibold hover:bg-emerald-600 flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[15px]">check</span>
                            Verify Finding
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRejectTarget(obs);
                              setRejectReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-status-critical/15 text-red-700 dark:text-red-300 border border-status-critical/30 text-xs font-semibold hover:bg-status-critical/25 flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[15px]">close</span>
                            Reject
                          </button>
                        </div>
                      )}
                      {obs.status === 'Pending Review' && !currentUser.permissions.verifyObservations && (
                        <div className="text-[11px] text-amber-600 dark:text-amber-300 italic">
                          Verification restricted for current role permissions.
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Reject Observation Modal requiring Forensic Reason */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject Observation ${rejectTarget?.id || ''}`}
        subtitle="Original AI output remains preserved in the immutable audit ledger."
      >
        <form onSubmit={handleConfirmReject} className="space-y-4">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high text-xs">
            <div className="font-bold">{rejectTarget?.label}</div>
            <p className="text-slate-500 dark:text-on-surface-variant mt-1">
              {rejectTarget?.description}
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Mandatory Forensic Justification
            </label>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain why this AI observation is inaccurate or non-evidentiary (e.g., lens glare, stationary fixture)..."
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-outline-variant text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!rejectReason.trim()}
              className="px-4 py-2 rounded-lg bg-status-critical text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
            >
              Confirm Rejection
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
