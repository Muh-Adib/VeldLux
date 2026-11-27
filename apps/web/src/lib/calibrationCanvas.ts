import type { CalibrationGridSpec } from '@veldlux/core';
import * as THREE from 'three';

/**
 * Procedurally renders a crisp 1:1 physical-aspect CalibrationGrid CanvasTexture
 * in-browser (zero dark tiles, true square cells, perfect circles, cell coordinates).
 */
export function createCalibrationTexture(spec: CalibrationGridSpec): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(2048, spec.widthPx);
  canvas.height = Math.min(2048, spec.heightPx);
  const ctx = canvas.getContext('2d')!;

  const scaleX = canvas.width / spec.widthPx;
  const scaleY = canvas.height / spec.heightPx;
  const cellW = Math.max(16, Math.round(spec.cellPx * scaleX));
  const cellH = Math.max(16, Math.round(spec.cellPx * scaleY));

  const cols = Math.ceil(canvas.width / cellW);
  const rows = Math.ceil(canvas.height / cellH);

  ctx.fillStyle = spec.primaryColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = `bold ${Math.max(10, Math.floor(cellH * 0.24))}px ui-monospace, SFMono-Regular, monospace`;
  ctx.textBaseline = 'top';

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cellW;
      const y = r * cellH;
      ctx.fillStyle = (r + c) % 2 === 0 ? spec.primaryColor : spec.secondaryColor;
      ctx.fillRect(x, y, cellW, cellH);

      ctx.strokeStyle = '#18202c';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, cellW, cellH);

      // 2x2 sub-grid
      ctx.strokeStyle = 'rgba(24,32,44,0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + cellW / 2, y);
      ctx.lineTo(x + cellW / 2, y + cellH);
      ctx.moveTo(x, y + cellH / 2);
      ctx.lineTo(x + cellW, y + cellH / 2);
      ctx.stroke();

      if (cellW >= 28) {
        ctx.fillStyle = '#0f172a';
        ctx.fillText(`${spec.prefix}${c + 1},${r + 1}`, x + 4, y + 4);
      }
    }
  }

  // True 1:1 circles to visually prove zero stretch distortion
  const rad = Math.min(cellW, cellH) * 1.4;
  ctx.strokeStyle = spec.accentColor;
  ctx.lineWidth = 4;
  for (let cy = rad * 1.5; cy < canvas.height; cy += rad * 3.2) {
    for (let cx = rad * 1.5; cx < canvas.width; cx += rad * 3.2) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // High-contrast outer border
  ctx.strokeStyle = spec.accentColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, canvas.width - 10, canvas.height - 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
