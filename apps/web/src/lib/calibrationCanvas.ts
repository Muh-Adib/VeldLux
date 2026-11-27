import type { CalibrationGridSpec } from '@veldlux/core';
import * as THREE from 'three';

const IMAGE_TEX_CACHE = new Map<string, THREE.Texture>();

export interface BuiltInMediaItem {
  id: string;
  label: string;
  url: string;
  category: 'magic-splash' | 'calibration';
}

export const BUILT_IN_MEDIA_LIBRARY: BuiltInMediaItem[] = [
  {
    id: 'ms-01',
    label: '01 · Entrance Underwater',
    url: '/magic-splash/assets/01_entrance_underwater.png',
    category: 'magic-splash',
  },
  {
    id: 'ms-02',
    label: '02 · Hologram Pool Ocean',
    url: '/magic-splash/assets/02_hologram_pool_ocean.png',
    category: 'magic-splash',
  },
  {
    id: 'ms-03',
    label: '03 · Floor Water Caustics',
    url: '/magic-splash/assets/03_floor_water_caustics.png',
    category: 'magic-splash',
  },
  {
    id: 'ms-04',
    label: '04 · Hutan Kabut Forest',
    url: '/magic-splash/assets/04_hutan_kabut_forest_clean.png',
    category: 'magic-splash',
  },
  {
    id: 'ms-05',
    label: '05 · Cincin Kabut Dolphin',
    url: '/magic-splash/assets/05_cincin_kabut_dolphin.png',
    category: 'magic-splash',
  },
  {
    id: 'cal-wuxga',
    label: '06 · WUXGA Alignment Grid',
    url: '/magic-splash/assets/06_calibration_grid_wuxga.png',
    category: 'calibration',
  },
];

/**
 * Loads and caches an image texture for custom/show media slots.
 */
export function getOrLoadMediaTexture(
  url: string,
  onLoad?: () => void,
): THREE.Texture {
  const cached = IMAGE_TEX_CACHE.get(url);
  if (cached) return cached;

  const loader = new THREE.TextureLoader();
  const tex = loader.load(url, () => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    onLoad?.();
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  IMAGE_TEX_CACHE.set(url, tex);
  return tex;
}

/**
 * Procedurally renders a crisp WUXGA technical test pattern (`test-pattern` mode).
 */
export function createTechnicalPatternTexture(groupName: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1920;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1920, 1200);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 1920; x += 120) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 1200);
    ctx.stroke();
  }
  for (let y = 0; y <= 1200; y += 120) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1920, y);
    ctx.stroke();
  }

  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 1912, 1192);
  ctx.beginPath();
  ctx.moveTo(0, 600);
  ctx.lineTo(1920, 600);
  ctx.moveTo(960, 0);
  ctx.lineTo(960, 1200);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(960, 600, 420, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 48px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`VELDLUX WUXGA · ${groupName.toUpperCase()}`, 960, 560);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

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
