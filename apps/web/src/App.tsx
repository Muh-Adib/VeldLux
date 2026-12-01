import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createMagicSplashPreset,
  createProjectFromPreset,
  getVenueMeshBuffers,
  importFlxJson,
  loadVenueFrom3DAsset,
  ProjectStore,
  registerVenueMeshBuffers,
  type FixtureKind,
  type CameraMode,
  type FloorPlanSpec,
  type StageFixture,
  type LayerMeshBuffer,
  type ProjectCommand,
  type ProjectorHead,
  type Vec3,
  type VeldLuxProject,
  type Venue,
} from '@veldlux/core';
import { InspectorPanel } from './components/InspectorPanel';
import { LayersPanel } from './components/LayersPanel';
import { PlayDock } from './components/PlayDock';
import {
  FloorPlanStudioModal,
  HeatmapOverlayPanel,
  LensViewModal,
  PlacementToolModal,
  QcAuditModal,
} from './components/StudioModals';
import { TopBar } from './components/TopBar';
import { MediaManagerPanel } from './components/MediaManagerPanel';
import { ProjectsModal } from './components/ProjectsModal';
import { saveProject } from './lib/projectLibrary';
import { Viewport3D, type MeasurePoints } from './components/Viewport3D';
import { connectLiveSync, type LiveSyncClient } from './lib/liveSync';

const LOCAL_DRAFT_KEY = 'veldlux_studio_v2_saved_snapshot';

export const App: React.FC = () => {
  const storeRef = useRef<ProjectStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new ProjectStore(createProjectFromPreset('blank-studio'));
  }
  const store = storeRef.current;

  const [project, setProject] = useState<VeldLuxProject>(() => store.getState());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mcpConnected, setMcpConnected] = useState(false);
  const [showBeams, setShowBeams] = useState(false);
  const [showTrusses, setShowTrusses] = useState(true);
  const [showSoffits, setShowSoffits] = useState(true);
  const [measureMode, setMeasureMode] = useState(false);
  const [measurePts, setMeasurePts] = useState<MeasurePoints>({ p1: null, p2: null });
  const [heatmapOpen, setHeatmapOpen] = useState(false);
  const [lensViewHeadId, setLensViewHeadId] = useState<string | null>(null);
  const [floorPlanModalOpen, setFloorPlanModalOpen] = useState(false);
  const [placementModalOpen, setPlacementModalOpen] = useState(false);
  const [qcModalOpen, setQcModalOpen] = useState(false);
  const [mediaManagerOpen, setMediaManagerOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [walkthroughProgress, setWalkthroughProgress] = useState(0.28);
  const syncRef = useRef<LiveSyncClient | null>(null);
  const realWahanaRef = useRef<{ venue: Venue; buffers: LayerMeshBuffer[] } | null>(null);

  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const dispatch = useCallback(
    (cmd: ProjectCommand) => {
      store.dispatch(cmd);
      syncRef.current?.sendCommand(cmd);
    },
    [store],
  );

  const handleUndo = useCallback(() => {
    store.undo();
    syncRef.current?.sendUndo();
  }, [store]);

  const handleRedo = useCallback(() => {
    store.redo();
    syncRef.current?.sendRedo();
  }, [store]);

  // Subscribe to ProjectStore + LiveSync Bridge + Auto-Load Real WAHANA_1.fbx!
  useEffect(() => {
    const unsub = store.subscribe((next) => setProject(next));
    const client = connectLiveSync(
      (remoteState) => store.applyRemoteState(remoteState),
      setMcpConnected,
    );
    syncRef.current = client;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/magic-splash/WAHANA_1.fbx');
        if (!res.ok || cancelled) return;
        const buf = await res.arrayBuffer();
        if (cancelled) return;
        const realVenue = await loadVenueFrom3DAsset(buf, 'WAHANA (1).fbx', {
          venueId: 'venue-wahana',
          venueName: 'WAHANA Magic Splash — The Jungle',
          modelUrl: '/magic-splash/WAHANA_1.fbx',
        });
        const wahanaBuffers = getVenueMeshBuffers('venue-wahana');
        if (wahanaBuffers) {
          realWahanaRef.current = { venue: realVenue, buffers: wahanaBuffers };
        }
        if (!cancelled && store.getState().venue.id === 'venue-wahana') {
          store.applyRemoteState({
            ...store.getState(),
            venue: realVenue,
          });
          store.dispatch({ type: 'DETECT_ALL_SURFACES' });
        }
      } catch {
        // Fallback analytic/BVH mesh remains active offline
      }
    })();

    return () => {
      cancelled = true;
      unsub();
      client.close();
    };
  }, [store]);

  // Re-apply cached real WAHANA_1.fbx geometry whenever user switches back to Magic Splash presets
  useEffect(() => {
    if (
      project.venue.id === 'venue-wahana' &&
      project.venue.layers.length < 5 &&
      realWahanaRef.current
    ) {
      registerVenueMeshBuffers('venue-wahana', realWahanaRef.current.buffers);
      store.applyRemoteState({
        ...store.getState(),
        venue: realWahanaRef.current.venue,
      });
      store.dispatch({ type: 'DETECT_ALL_SURFACES' });
    }
  }, [project.venue.id, project.venue.layers.length, store]);

  // Global Studio Keyboard Shortcuts (`Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+S`, `Shift+\``, `Esc`)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(store.getState()));
        flashNotice('Saved project snapshot locally');
      } else if (e.shiftKey && e.code === 'Backquote') {
        e.preventDefault();
        setDockExpanded((v) => !v);
      } else if (e.ctrlKey && e.key === '1') {
        e.preventDefault();
        dispatch({ type: 'SET_CAMERA_MODE', mode: 'free-3d' });
        flashNotice('Design Workspace (Ctrl+1)');
      } else if (e.ctrlKey && e.key === '2') {
        e.preventDefault();
        dispatch({ type: 'SET_CAMERA_MODE', mode: 'walkthrough' });
        flashNotice('Simulate Workspace (Ctrl+2) — editing disabled');
      } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        if (['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
        const modes: CameraMode[] = ['free-3d', 'top-ortho', 'section', 'walkthrough'];
        e.preventDefault();
        dispatch({ type: 'SET_CAMERA_MODE', mode: modes[Number(e.key) - 1] });
      } else if (e.key === 'Escape') {
        if (measureMode) setMeasureMode(false);
        if (store.getState().cameraMode === 'walkthrough') {
          dispatch({ type: 'SET_CAMERA_MODE', mode: 'free-3d' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo, measureMode, dispatch, store, flashNotice]);


  const qc = useMemo(() => store.runQcAudit(), [project, store]);

  const downloadText = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport3DModel = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const venue = await loadVenueFrom3DAsset(buf, file.name);
      dispatch({ type: 'SET_VENUE', venue });
      flashNotice(`Loaded 3D Venue "${file.name}" (scale ${venue.scaleFactor}×)`);
    } catch (err) {
      flashNotice(`Failed to parse 3D model: ${String(err)}`);
    }
  };

  const handleImportFlx = async (file: File) => {
    try {
      const txt = await file.text();
      const raw = JSON.parse(txt) as Record<string, unknown>;
      if (raw.version === '2.0' && raw.venue && raw.projectors) {
        dispatch({ type: 'REPLACE_PROJECT', project: raw as unknown as VeldLuxProject });
        flashNotice(`Opened VeldLux 2.0 project "${file.name}"`);
      } else {
        const converted = importFlxJson(raw, project.venue);
        dispatch({ type: 'REPLACE_PROJECT', project: converted });
        flashNotice(`Imported FieldLux project (${converted.projectors.length} projectors)`);
      }
    } catch (err) {
      flashNotice(`Import failed: ${String(err)}`);
    }
  };

  const handleMeasurePoint = (pt: Vec3) => {
    setMeasurePts((prev) => {
      if (!prev.p1 || (prev.p1 && prev.p2)) return { p1: pt, p2: null };
      return { p1: prev.p1, p2: pt };
    });
  };

  const handleAddQuickFixture = (kind: FixtureKind) => {
    const b = project.venue.bounds;
    const cx = Math.round(((b.min.x + b.max.x) / 2) * 10) / 10;
    const cz = Math.round(((b.min.z + b.max.z) / 2) * 10) / 10;
    const id = `fx-${kind}-${Date.now().toString(36).slice(-4)}`;
    dispatch({
      type: 'UPSERT_FIXTURES',
      fixtures: [
        {
          id,
          name: `${kind.toUpperCase()}-${project.fixtures.length + 1}`,
          kind,
          position: { x: cx, y: kind === 'fog-machine' ? 0.35 : 3.8, z: cz },
          target: { x: cx, y: 0.1, z: cz - 1.5 },
        },
      ],
    });
    setSelectedId(id);
  };

  const handleApplyAllShowArt = () => {
    const artByOrientation: Record<string, [string, string]> = {
      'wall-left': ['/magic-splash/assets/02_hologram_pool_ocean.png', '02 · Hologram Pool Ocean'],
      'wall-right': ['/magic-splash/assets/04_hutan_kabut_forest_clean.png', '04 · Hutan Kabut Forest'],
      floor: ['/magic-splash/assets/03_floor_water_caustics.png', '03 · Floor Water Caustics'],
      custom: ['/magic-splash/assets/05_cincin_kabut_dolphin.png', '05 · Cincin Kabut Dolphin'],
    };
    for (const g of project.groups) {
      const [url, label] = artByOrientation[g.orientation] ?? artByOrientation.custom;
      dispatch({
        type: 'SET_GROUP_MEDIA',
        groupId: g.id,
        mediaMode: 'custom-media',
        mediaUrl: url,
        mediaName: label,
        fitMode: 'stretch',
      });
    }
    flashNotice('Applied Magic Splash WUXGA Show Art across all Screen Groups');
  };

  const lensViewHead = project.projectors.find((p) => p.id === lensViewHeadId);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0e14] text-slate-100">
      <TopBar
        project={project}
        qc={qc}
        mcpConnected={mcpConnected}
        canUndo={store.canUndo()}
        canRedo={store.canRedo()}
        measureMode={measureMode}
        heatmapOpen={heatmapOpen}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onCameraMode={(mode) => dispatch({ type: 'SET_CAMERA_MODE', mode })}
        onOpenMediaManager={() => setMediaManagerOpen(true)}
        onDisplayUnit={(unit) => dispatch({ type: 'SET_DISPLAY_UNIT', unit })}
        onToggleMeasure={() => {
          setMeasureMode((m) => !m);
          setMeasurePts({ p1: null, p2: null });
        }}
        onToggleHeatmap={() => setHeatmapOpen((h) => !h)}
        onOpenFloorPlanStudio={() => setFloorPlanModalOpen(true)}
        onOpenPlacementTool={() => setPlacementModalOpen(true)}
        onOpenQcModal={() => setQcModalOpen(true)}
        onImport3DModel={handleImport3DModel}
        onImportFlx={handleImportFlx}
        onSaveLocal={() => {
          localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(project));
          flashNotice('Saved project snapshot locally');
        }}
        onOpenProjects={() => setProjectsOpen(true)}
        onSaveToProjects={async () => {
          try {
            await saveProject(project.id, project.name, project);
            flashNotice(`Saved "${project.name}" to Projects`);
          } catch (err) {
            flashNotice(`Failed to save project: ${String(err)}`);
          }
        }}
        onRevertLocal={() => {
          const saved = localStorage.getItem(LOCAL_DRAFT_KEY);
          if (saved) {
            dispatch({ type: 'REPLACE_PROJECT', project: JSON.parse(saved) as VeldLuxProject });
            flashNotice('Reverted to saved snapshot');
          } else {
            flashNotice('No saved snapshot found yet');
          }
        }}
        onExportTechRiderMd={() =>
          downloadText(
            `${project.id}-tech-rider.md`,
            store.exportTechRiderMarkdown(),
            'text/markdown',
          )
        }
        onExportTechRiderHtml={() =>
          downloadText(
            `${project.id}-tech-rider.html`,
            store.exportTechRiderHtml(),
            'text/html',
          )
        }
        onExportTechRiderPdf={() => {
          // Open the printable HTML rider in a new window and trigger print → Save as PDF
          const w = window.open('', '_blank', 'width=1100,height=800');
          if (!w) {
            flashNotice('Popup blocked — allow popups to export PDF Tech Rider');
            return;
          }
          w.document.write(store.exportTechRiderHtml());
          w.document.close();
          w.focus();
          w.addEventListener('load', () => w.print());
          setTimeout(() => w.print(), 400);
        }}
        onExportFlxJson={() =>
          downloadText(
            `${project.id}.flx.json`,
            JSON.stringify(store.exportFlxJson(), null, 2),
            'application/json',
          )
        }
        onEnable1to1={() => dispatch({ type: 'ENABLE_CALIBRATION_1TO1' })}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <LayersPanel
          project={project}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onToggleLayer={(layerId, visible) =>
            dispatch({ type: 'TOGGLE_LAYER_VISIBILITY', layerId, visible })
          }
          onIsolateLayer={(layerId) => dispatch({ type: 'ISOLATE_LAYER', layerId })}
          onSetLayerRole={(layerId, role) => dispatch({ type: 'SET_LAYER_ROLE', layerId, role })}
          onUpdateGroup={(grp) => dispatch({ type: 'UPSERT_GROUPS', groups: [grp] })}
          onCreateGroupFromSelection={(name, ids) =>
            dispatch({
              type: 'CREATE_GROUP_FROM_SELECTION',
              groupId: `grp-${Date.now().toString(36).slice(-4)}`,
              name,
              orientation: 'custom',
              color: '#c084fc',
              projectorIds: ids,
            })
          }
          onAddQuickFixture={handleAddQuickFixture}
          onCreateEmptyGroup={(name) =>
            dispatch({
              type: 'CREATE_GROUP_FROM_SELECTION',
              groupId: `grp-${Date.now().toString(36).slice(-4)}`,
              name,
              orientation: 'custom',
              color: '#c084fc',
              projectorIds: [],
            })
          }
          onDeleteGroup={(groupId) => dispatch({ type: 'DELETE_GROUP', groupId })}
        />

        <main className="relative flex min-w-0 flex-1 flex-col">
          {/* Viewport Overlay Toggles */}
          <div className="pointer-events-auto absolute left-3 top-3 z-10 flex items-center gap-2 rounded-md border border-slate-800 bg-[#0d121b]/90 px-2.5 py-1 text-[11px] backdrop-blur">
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-200">
              <input
                type="checkbox"
                checked={showTrusses}
                onChange={(e) => setShowTrusses(e.target.checked)}
                className="accent-cyan-400"
              />
              Trusses
            </label>
            <span className="text-slate-700">|</span>
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-200">
              <input
                type="checkbox"
                checked={showSoffits}
                onChange={(e) => setShowSoffits(e.target.checked)}
                className="accent-amber-400"
              />
              Soffits
            </label>
            <span className="text-slate-700">|</span>
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-200">
              <input
                type="checkbox"
                checked={showBeams}
                onChange={(e) => setShowBeams(e.target.checked)}
                className="accent-cyan-400"
              />
              Beams
            </label>
            {measureMode && (
              <>
                <span className="text-slate-700">|</span>
                <span className="font-medium text-rose-300">
                  Click 2 points on 3D Venue to measure
                </span>
              </>
            )}
          </div>

          {/* Non-blocking status pill */}
          {statusNotice && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-full border border-cyan-500/40 bg-[#0d121b]/95 px-3.5 py-1 text-xs font-medium text-cyan-200 shadow-lg"
            >
              {statusNotice}
            </div>
          )}

          {heatmapOpen && (
            <HeatmapOverlayPanel
              project={project}
              onPatchEnvironment={(patch) => dispatch({ type: 'SET_ENVIRONMENT', patch })}
              onClose={() => setHeatmapOpen(false)}
            />
          )}

          <Viewport3D
            project={project}
            selectedId={selectedId}
            onSelect={setSelectedId}
            showBeams={showBeams}
            showTrusses={showTrusses}
            showSoffits={showSoffits}
            measureMode={measureMode}
            measurePts={measurePts}
            onMeasurePoint={handleMeasurePoint}
            walkthroughProgress={walkthroughProgress}
            onUpdateProjector={(head) =>
              dispatch({
                type: 'UPSERT_PROJECTORS',
                projectors: [head as ProjectorHead],
              })
            }
            onUpdateFixture={(fx) =>
              dispatch({
                type: 'UPSERT_FIXTURES',
                fixtures: [fx as StageFixture],
              })
            }
          />
        </main>

        <MediaManagerPanel
          open={mediaManagerOpen}
          onClose={() => setMediaManagerOpen(false)}
          currentProject={project}
          undoSnapshots={store.getHistorySnapshots()}
          getLatestProjectState={() => ({
            currentProject: store.getState(),
            undoSnapshots: store.getHistorySnapshots(),
          })}
          localDraftKey={LOCAL_DRAFT_KEY}
          groups={project.groups}
          onAssign={(groupId, url, name, kind) =>
            dispatch({
              type: 'SET_GROUP_MEDIA',
              groupId,
              mediaMode: 'custom-media',
              mediaUrl: url,
              mediaName: name,
              mediaKind: kind,
            })
          }
          onResetGroupMedia={(groupId) =>
            dispatch({
              type: 'SET_GROUP_MEDIA',
              groupId,
              mediaMode: 'calibration-1to1',
              mediaUrl: undefined,
              mediaName: undefined,
              mediaKind: undefined,
            })
          }
        />

        <ProjectsModal
          open={projectsOpen}
          onClose={() => setProjectsOpen(false)}
          currentProjectId={project.id}
          onOpenProject={(snapshot) => {
            dispatch({
              type: 'REPLACE_PROJECT',
              project: snapshot as VeldLuxProject,
            });
            flashNotice('Project opened from Projects library');
          }}
          onNewProject={() => {
            const next = createProjectFromPreset('blank-studio');
            dispatch({ type: 'REPLACE_PROJECT', project: next });
            setSelectedId(null);
            flashNotice('New empty project started — import your 3D assets via Import 3D Model');
          }}
          onOpenSample={() => {
            const next = createMagicSplashPreset();
            dispatch({ type: 'REPLACE_PROJECT', project: next });
            setSelectedId(next.projectors[0]?.id ?? null);
            flashNotice('Magic Splash sample opened (editable, not a preset)');
          }}
        />

        <InspectorPanel
          project={project}
          selectedId={selectedId}
          onUpdateProjector={(head: ProjectorHead) =>
            dispatch({ type: 'UPSERT_PROJECTORS', projectors: [head] })
          }
          onUpdateGroup={(grp) => dispatch({ type: 'UPSERT_GROUPS', groups: [grp] })}
          onSnapProjectorToTruss={(id) => dispatch({ type: 'SNAP_PROJECTOR_TO_TRUSS', id })}
          onDuplicateProjector={(head) => {
            const dupId = `${head.id}-copy-${Date.now().toString(36).slice(-3)}`;
            dispatch({
              type: 'UPSERT_PROJECTORS',
              projectors: [
                {
                  ...head,
                  id: dupId,
                  name: `${head.name} Copy`,
                  position: { ...head.position, x: head.position.x + 1.2 },
                },
              ],
            });
            setSelectedId(dupId);
          }}
          onOpenLensView={(head) => setLensViewHeadId(head.id)}
          onDeleteProjector={(id) => {
            dispatch({ type: 'DELETE_PROJECTOR', id });
            setSelectedId(null);
          }}
          onUpdateFixture={(fx) => dispatch({ type: 'UPSERT_FIXTURES', fixtures: [fx] })}
          onDeleteFixture={(id) => {
            dispatch({ type: 'DELETE_FIXTURE', id });
            setSelectedId(null);
          }}
          onPatchEnvironment={(patch) => dispatch({ type: 'SET_ENVIRONMENT', patch })}
        />
      </div>

      <PlayDock
        project={project}
        qc={qc}
        selectedId={selectedId}
        expanded={dockExpanded}
        onToggleExpand={() => setDockExpanded((e) => !e)}
        onSelectHead={setSelectedId}
        onStep={(step) => {
          dispatch({ type: 'SET_PLAY_STEP', step });
          if (step === 'show') dispatch({ type: 'SET_CAMERA_MODE', mode: 'walkthrough' });
        }}
        onDetectSurfaces={() => dispatch({ type: 'DETECT_ALL_SURFACES' })}
        onUpdateGroup={(grp) => dispatch({ type: 'UPSERT_GROUPS', groups: [grp] })}
        onGroupBlend={(groupId, enabled, curve) =>
          dispatch({ type: 'SET_GROUP_BLEND', groupId, enabled, curve })
        }
        onSetGroupMedia={(groupId, mediaMode, mediaUrl, mediaName, fitMode, mediaKind) =>
          dispatch({ type: 'SET_GROUP_MEDIA', groupId, mediaMode, mediaUrl, mediaName, fitMode, mediaKind })
        }
        onNotify={flashNotice}
        onUpdateWarpAndMasks={(id, cornerPin, masks) =>
          dispatch({ type: 'UPDATE_HEAD_WARP_AND_MASKS', id, cornerPin, masks })
        }
        onApplyAllShowArt={handleApplyAllShowArt}
        walkthroughProgress={walkthroughProgress}
        onWalkthroughProgress={(v) => {
          setWalkthroughProgress(v);
          if (project.cameraMode !== 'walkthrough') {
            dispatch({ type: 'SET_CAMERA_MODE', mode: 'walkthrough' });
          }
        }}
      />

      {/* Modals */}
      {lensViewHead && (
        <LensViewModal
          head={lensViewHead}
          project={project}
          onClose={() => setLensViewHeadId(null)}
        />
      )}

      {floorPlanModalOpen && (
        <FloorPlanStudioModal
          initialPlan={project.venue.floorPlan}
          onExtrude={(spec: FloorPlanSpec, venueName: string) => {
            dispatch({ type: 'EXTRUDE_FLOOR_PLAN', spec, venueName });
            flashNotice(`Extruded 2D Floor Plan into 3D Venue "${venueName}"`);
          }}
          onClose={() => setFloorPlanModalOpen(false)}
        />
      )}

      {placementModalOpen && (
        <PlacementToolModal
          project={project}
          onApplyHeads={(heads) => {
            dispatch({ type: 'UPSERT_PROJECTORS', projectors: heads });
            flashNotice(`Added ${heads.length} calibrated Projector Heads`);
          }}
          onClose={() => setPlacementModalOpen(false)}
        />
      )}

      {qcModalOpen && (
        <QcAuditModal
          qc={qc}
          onSelectHead={setSelectedId}
          onClose={() => setQcModalOpen(false)}
        />
      )}
    </div>
  );
};
