import React, { useRef } from 'react';
import type { MonitorStatus, RoiRect } from '../types';

interface RoiOverlayProps {
  roi: RoiRect;
  editable: boolean;
  status: MonitorStatus;
  settleProgress: number;
  onChange: (next: RoiRect) => void;
  onChangeEnd: () => void;
}

type DragKind = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_SIZE = 0.12;

export const RoiOverlay: React.FC<RoiOverlayProps> = ({
  roi,
  editable,
  status,
  settleProgress,
  onChange,
  onChangeEnd,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    kind: DragKind;
    startX: number;
    startY: number;
    orig: RoiRect;
  } | null>(null);

  const startDrag = (kind: DragKind) => (e: React.PointerEvent) => {
    if (!editable) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...roi },
    };
  };

  const handleMove = (e: React.PointerEvent) => {
    if (!dragRef.current || !containerRef.current) return;
    e.stopPropagation();
    const rect = containerRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dx = (e.clientX - dragRef.current.startX) / rect.width;
    const dy = (e.clientY - dragRef.current.startY) / rect.height;
    const o = dragRef.current.orig;

    let { x, y, w, h } = o;

    if (dragRef.current.kind === 'move') {
      x = Math.min(1 - w, Math.max(0, o.x + dx));
      y = Math.min(1 - h, Math.max(0, o.y + dy));
    } else {
      if (dragRef.current.kind.includes('e')) {
        w = Math.min(1 - o.x, Math.max(MIN_SIZE, o.w + dx));
      }
      if (dragRef.current.kind.includes('s')) {
        h = Math.min(1 - o.y, Math.max(MIN_SIZE, o.h + dy));
      }
      if (dragRef.current.kind.includes('w')) {
        const right = o.x + o.w;
        x = Math.min(right - MIN_SIZE, Math.max(0, o.x + dx));
        w = right - x;
      }
      if (dragRef.current.kind.includes('n')) {
        const bottom = o.y + o.h;
        y = Math.min(bottom - MIN_SIZE, Math.max(0, o.y + dy));
        h = bottom - y;
      }
    }

    onChange({
      x: Number(x.toFixed(3)),
      y: Number(y.toFixed(3)),
      w: Number(w.toFixed(3)),
      h: Number(h.toFixed(3)),
    });
  };

  const handleEnd = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
    onChangeEnd();
  };

  const borderColor =
    status === 'analyzing'
      ? '#38bdf8'
      : status === 'settling'
        ? '#f59e0b'
        : status === 'motion'
          ? '#ef4444'
          : editable
            ? '#22c55e'
            : 'rgba(34, 197, 94, 0.72)';

  return (
    <div ref={containerRef} className="roi-layer">
      <div
        className={`roi-box ${editable ? 'is-editable' : ''}`}
        style={{
          left: `${roi.x * 100}%`,
          top: `${roi.y * 100}%`,
          width: `${roi.w * 100}%`,
          height: `${roi.h * 100}%`,
          borderColor,
        }}
        onPointerDown={startDrag('move')}
        onPointerMove={handleMove}
        onPointerUp={handleEnd}
        onPointerCancel={handleEnd}
      >
        <div className="roi-tag" style={{ backgroundColor: borderColor }}>
          {editable
            ? 'DRAG OVER TRACKMAN TILES'
            : status === 'settling'
              ? `SETTLING ${Math.round(settleProgress * 100)}%`
              : status === 'motion'
                ? 'TILES UPDATING'
                : status === 'analyzing'
                  ? 'READING...'
                  : 'DATA TILES ROI'}
        </div>

        {status === 'settling' && (
          <div className="roi-settle-bar">
            <div
              className="roi-settle-fill"
              style={{ width: `${Math.round(settleProgress * 100)}%` }}
            />
          </div>
        )}

        {editable && (
          <>
            <div
              className="roi-handle nw"
              onPointerDown={startDrag('nw')}
              onPointerMove={handleMove}
              onPointerUp={handleEnd}
            />
            <div
              className="roi-handle ne"
              onPointerDown={startDrag('ne')}
              onPointerMove={handleMove}
              onPointerUp={handleEnd}
            />
            <div
              className="roi-handle sw"
              onPointerDown={startDrag('sw')}
              onPointerMove={handleMove}
              onPointerUp={handleEnd}
            />
            <div
              className="roi-handle se"
              onPointerDown={startDrag('se')}
              onPointerMove={handleMove}
              onPointerUp={handleEnd}
            />
          </>
        )}
      </div>
    </div>
  );
};
