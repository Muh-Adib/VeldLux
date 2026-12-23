import {
  loadVenueFrom3DAsset,
  parseMediaLibraryRef,
  type VeldLuxProject,
} from '@veldlux/core';
import { getMediaAssetRecord } from './mediaLibrary';

export interface MissingProjectAsset {
  assetId: string;
  location: string;
  kind: 'model' | 'floorplan' | 'media';
  targetKind?: 'venue' | 'group' | 'projector';
  targetId?: string;
  expectedName?: string;
}

export interface ProjectRehydrationResult {
  project: VeldLuxProject;
  rehydratedModel: boolean;
  missingAssets: MissingProjectAsset[];
}

/**
 * Rehydrates local 3D venue models and verifies all `media-library://`
 * references (venue model, floorplan image, screen group media, projector media)
 * against IndexedDB `veldlux-media`. Missing or soft-deleted assets are
 * reported explicitly so the UI can offer relink without silent replacement.
 */
export async function rehydrateProjectAssets(
  project: VeldLuxProject,
): Promise<ProjectRehydrationResult> {
  const missingAssets: MissingProjectAsset[] = [];
  let nextProject = project;
  let rehydratedModel = false;

  // 1. Venue 3D model
  const modelAssetId = parseMediaLibraryRef(project.venue?.modelUrl);
  if (modelAssetId) {
    const rec = await getMediaAssetRecord(modelAssetId).catch(() => null);
    if (!rec || rec.deletedAt != null) {
      missingAssets.push({
        assetId: modelAssetId,
        location: `Venue 3D Model "${project.venue.name}"`,
        kind: 'model',
        targetId: project.venue.id,
        expectedName: project.venue.fileName,
      });
    } else {
      try {
        const buf = await rec.blob.arrayBuffer();
        const rehydratedVenue = await loadVenueFrom3DAsset(
          buf,
          project.venue.fileName || rec.name,
          {
            venueId: project.venue.id,
            venueName: project.venue.name,
            modelUrl: project.venue.modelUrl,
            // Calibrate tool: reproduce the persisted per-model scale & up-axis exactly.
            ...(project.venue.calibration && project.venue.calibration.method !== 'auto'
              ? {
                  forceScale: project.venue.calibration.scaleFactor,
                  upAxis: project.venue.calibration.upAxis,
                }
              : {}),
          },
        );
        nextProject = {
          ...nextProject,
          venue: {
            ...project.venue,
            layers: rehydratedVenue.layers,
            bounds: rehydratedVenue.bounds,
            trusses: project.venue.trusses.length > 0 ? project.venue.trusses : rehydratedVenue.trusses,
            soffits: project.venue.soffits.length > 0 ? project.venue.soffits : rehydratedVenue.soffits,
          },
        };
        rehydratedModel = true;
      } catch {
        missingAssets.push({
          assetId: modelAssetId,
          location: `Venue 3D Model "${project.venue.name}" (gagal parse)`,
          kind: 'model',
          targetId: project.venue.id,
          expectedName: project.venue.fileName,
        });
      }
    }
  }

  // 2. Venue floorplan image
  const floorPlanAssetId = parseMediaLibraryRef(project.venue?.floorPlan?.imageUrl);
  if (floorPlanAssetId) {
    const rec = await getMediaAssetRecord(floorPlanAssetId).catch(() => null);
    if (!rec || rec.deletedAt != null) {
      missingAssets.push({
        assetId: floorPlanAssetId,
        location: `Floor Plan "${project.venue.name}"`,
        kind: 'floorplan',
        targetId: project.venue.id,
        expectedName: project.venue.floorPlan?.fileName,
      });
    }
  }

  // 3. Screen groups
  if (Array.isArray(project.groups)) {
    for (const g of project.groups) {
      if (g.mediaMode === 'custom-media') {
        const assetId = parseMediaLibraryRef(g.mediaUrl);
        if (assetId) {
          const rec = await getMediaAssetRecord(assetId).catch(() => null);
          if (!rec || rec.deletedAt != null) {
            missingAssets.push({
              assetId,
              location: `Screen Group "${g.name}"`,
              kind: 'media',
              targetKind: 'group',
              targetId: g.id,
              expectedName: g.mediaName,
            });
          }
        }
      }
    }
  }

  // 4. Projectors
  if (Array.isArray(project.projectors)) {
    for (const p of project.projectors) {
      const assetId = parseMediaLibraryRef(p.customMediaUrl);
      if (assetId) {
        const rec = await getMediaAssetRecord(assetId).catch(() => null);
        if (!rec || rec.deletedAt != null) {
          missingAssets.push({
            assetId,
            location: `Projector "${p.name}"`,
            kind: 'media',
            targetKind: 'projector',
            targetId: p.id,
          });
        }
      }
    }
  }

  return { project: nextProject, rehydratedModel, missingAssets };
}
