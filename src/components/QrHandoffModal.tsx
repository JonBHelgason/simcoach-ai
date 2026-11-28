import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, QrCode, Smartphone, X } from 'lucide-react';
import {
  encodeHandoffUrl,
  type EncodedHandoff,
  type HandoffPayload,
} from '../utils/qrHandoff';

interface QrHandoffModalProps {
  payload: HandoffPayload | null;
  onClose: () => void;
}

export const QrHandoffModal: React.FC<QrHandoffModalProps> = ({
  payload,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [encoded, setEncoded] = useState<EncodedHandoff | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!payload) return;
    let cancelled = false;
    setError(null);
    setCopied(false);

    encodeHandoffUrl(payload)
      .then(async (res) => {
        if (cancelled) return;
        setEncoded(res);
        const dataUrl = await QRCode.toDataURL(res.url, {
          width: 340,
          margin: 2,
          errorCorrectionLevel: res.url.length > 1200 ? 'L' : 'M',
          color: {
            dark: '#050708',
            light: '#ffffff',
          },
        });
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Could not build QR handoff.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [payload]);

  if (!payload) return null;

  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  const handleCopy = async () => {
    if (!encoded) return;
    try {
      await navigator.clipboard.writeText(encoded.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card qr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <div className="row-gap-sm">
            <QrCode size={18} className="accent-green" />
            <h3>Send to Nothing Phone (2)</h3>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </div>

        <p className="muted-sm">
          {payload.kind === 'plan'
            ? 'Scan with your phone camera to transfer your active Training Plan & At-Home drills.'
            : `Scan with your phone camera to import "${payload.session?.title || 'Session'}"${payload.activePlan ? ' + your active Training Plan' : ''}.`}
        </p>

        {isLocalhost && (
          <div className="notice-pill">
            Tip: Open your GitHub Pages URL (<code>jonbhelgason.github.io/simcoach-ai</code>)
            so the QR link opens directly on your phone anywhere.
          </div>
        )}

        {error ? (
          <div className="error-box">{error}</div>
        ) : (
          <div className="qr-frame">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="SimCoach QR Handoff" className="qr-img" />
            ) : (
              <div className="qr-loading">Generating QR…</div>
            )}
          </div>
        )}

        {encoded && (
          <div className="qr-meta">
            <div className="row-gap-sm">
              <Smartphone size={14} className="accent-green" />
              <span>
                {payload.kind === 'plan'
                  ? 'Active Training Plan ready'
                  : `${encoded.shotsIncluded} of ${encoded.totalShots} shots packed${payload.activePlan ? ' + Training Plan' : ''}`}
              </span>
            </div>
            {encoded.trimmedText && (
              <span className="muted-xs">
                Compact mode: kept all TrackMan numbers &amp; headlines for easy scanning.
              </span>
            )}
            {encoded.truncatedShots && (
              <span className="muted-xs">
                Showing the latest {encoded.shotsIncluded} shots to keep the QR fast to scan
                (use Coach → Export JSON for full multi-session backups).
              </span>
            )}
          </div>
        )}

        <div className="two-col">
          <button
            className="btn-secondary"
            disabled={!encoded}
            onClick={handleCopy}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Link Copied!' : 'Copy Share Link'}
          </button>
          <button className="btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
