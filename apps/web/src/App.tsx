import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createMagicSplashPreset,
  createProjectFromPreset,
  createProjectorAtSurfacePick,
  extractHandoffProjectSnapshot,
  extractVenueTargetPartitions,
  extrudeVenueFromFloorPlan,
  getVenueMeshBuffers,
  hasVenueMeshBuffers,
  importFlxJson,
  findSceneItem,
  DEFAULT_LED_CABINET_ID,
  planDuplicateSceneItemIds,
  loadVenueFrom3DAsset,
  parseDxfToFloorPlan,
  ProjectStore,
  raycastVenue,
  registerVenueMeshBuffers,
  resolveVenueFloorZones,
  toggleSurfaceTargetFromPick,
  toMediaLibraryRef,
  type FixtureKind,
  type CameraMode,
  type ControlPowerDevice,
  type ControlPowerKind,
  type ProductionCable,
  defaultPortUniverses,
  fixtureFieldsFromCatalog,
  hydrateStageFixture,
  withAutoPatch,
  type FloorPlanSpec,
  type LayerRole,
  type StageFixture,
  type LayerMeshBuffer,
  type ProjectCommand,
  type ProjectionTargetPartition,
  type ProjectorHead,
  type ScaleFigure,
  type Vec3,
  type VeldLuxProject,
  type Venue,
  type ViewportVisualMode,
} from '@veldlux/core';
import { InspectorPanel } from './components/InspectorPanel';
import LeftToolRail from './components/LeftToolRail';
import type { GizmoTransformMode } from './components/ProjectionGizmo';
import { LayersPanel } from './components/LayersPanel';
import type { CatalogFixturePick } from './components/AddEquipmentPopover';
import { PlayDock } from './components/PlayDock';
import {
  FloorPlanStudioModal,
  HeatmapOverlayPanel,
  LensViewModal,
  McpStatusModal,
  PlacementToolModal,
  QcAuditModal,
} from './components/StudioModals';
import { TopBar } from './components/TopBar';
import { MediaManagerPanel } from './components/MediaManagerPanel';
import { ProjectsModal } from './components/ProjectsModal';
import { AccountSettingsModal } from './components/AccountSettingsModal';
import {
  applySettingsToDocument,
  loadLocalProfiles,
  loadLocalSettings,
  saveLocalProfiles,
  saveLocalSettings,
  switchLocalProfile,
  type LayoutPrefs,
  type LocalAccountProfile,
  type VeldLuxSettings,
} from './lib/localSettings';
import {
  loadProject,
  saveProjectWithVersion,
  saveSnapshotAs,
} from './lib/projectLibrary';
import { validateProjectSnapshot } from './lib/projectValidation';
import { saveMediaAsset } from './lib/mediaLibrary';
import {
  rehydrateProjectAssets,
  type MissingProjectAsset,
} from './lib/projectRehydration';
import {
  Viewport3D,
  type Import3DBannerState,
  type MeasurePoints,
  type SurfacePickEvent,
  type ViewportInteractionTool,
} from './components/Viewport3D';
import { AddProjectorPopover } from './components/AddProjectorPopover';
import CalibrateModelPanel from './components/CalibrateModelPanel';
import { FeasibilityPlannerModal } from './components/FeasibilityPlannerModal';
import {
  connectLiveSync,
  resolveMcpApiBaseUrl,
  type LiveSyncClient,
  type LiveSyncSessionInfo,
} from './lib/liveSync';
import {
  downloadBinary,
  exportHandoffZipBytes,
  exportPlanPdfBytes,
  exportPlanSvg,
  exportRiderPdfBytes,
  exportRiderText,
} from './lib/handoffExport';
import {
  HelpPanelModal,
  OnboardingTour,
} from './components/guide';
import { clearTabPresence, publishTabPresence } from './lib/crossTabCoordinator';

const LOCAL_DRAFT_KEY = 'veldlux_studio_v2_saved_snapshot';
const ONBOARDING_TOUR_KEY = 'veldlux_onboarding_tour_completed';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<VeldLuxSettings>(() => loadLocalSettings());
  const [profiles, setProfiles] = useState<LocalAccountProfile[]>(() => loadLocalProfiles());
  const [settingsOpen, setSettingsOpen] = useState(false);

  const storeRef = useRef<ProjectStore | null>(null);
  if (!storeRef.current) {
    const initial = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    initial.displayUnit = settings.displayUnit;
    initial.workspaceMode = settings.workspaceDefault;
    initial.ambientLux = settings.projectDefaults.ambientLux;
    initial.venue = {
      ...initial.venue,
      reflectance: settings.projectDefaults.reflectance,
    };
    initial.humanReferenceVisible = settings.viewportPrefs.humanReferenceVisible;
    storeRef.current = new ProjectStore(initial);
  }
  const store = storeRef.current;

  const [project, setProject] = useState<VeldLuxProject>(() => store.getState());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mcpConnected, setMcpConnected] = useState(false);
  const [mcpSession, setMcpSession] = useState<LiveSyncSessionInfo | null>(null);
  const [previewHeads, setPreviewHeads] = useState<ProjectorHead[]>([]);
  const [previewPartitions, setPreviewPartitions] = useState<ProjectionTargetPartition[]>([]);
  const [hoveredPartitionId, setHoveredPartitionId] = useState<string | null>(null);
  const [showBeams, setShowBeams] = useState(() => settings.viewportPrefs.showBeams);
  const [showTrusses, setShowTrusses] = useState(() => settings.viewportPrefs.showTrusses);
  const [showSoffits, setShowSoffits] = useState(() => settings.viewportPrefs.showSoffits);
  const [visualMode, setVisualMode] = useState<ViewportVisualMode>(() => settings.viewportPrefs.visualMode);
  const [viewportBrightness, setViewportBrightness] = useState<number>(() => settings.viewportPrefs.viewportBrightness);
  const [fitCameraTick, setFitCameraTick] = useState(0);
  const [focusSelectedTick, setFocusSelectedTick] = useState(0);
  const [gizmoMode, setGizmoMode] = useState<GizmoTransformMode>('translate');

  // Keep XYZ gizmo anchored directly on the projector body whenever switching selection
  useEffect(() => {
    setGizmoMode((prev) => (prev === 'aim' ? 'translate' : prev));
  }, [selectedId]);
  const [addProjectorOpen, setAddProjectorOpen] = useState(false);
  const [addProjectorSpecId, setAddProjectorSpecId] = useState<string | undefined>(undefined);
  const [importBanner, setImportBanner] = useState<Import3DBannerState | null>(null);
  const lastImportRef = useRef<{ bytes: ArrayBuffer; fileName: string; modelUrl?: string } | null>(null);
  const [measureMode, setMeasureMode] = useState(false);
  const [measurePts, setMeasurePts] = useState<MeasurePoints>({ p1: null, p2: null });
  const [viewportTool, setViewportTool] = useState<ViewportInteractionTool>('select');
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [pendingMountPoint, setPendingMountPoint] = useState<Vec3 | null>(null);
  const [placeSpecId, setPlaceSpecId] = useState<string>('viewsonic-lsd400hd-st');
  const [floorPlanDxfPrefill, setFloorPlanDxfPrefill] = useState<{
    dxfText: string;
    venueName: string;
  } | null>(null);
  const [heatmapOpen, setHeatmapOpen] = useState(false);
  const [lensViewHeadId, setLensViewHeadId] = useState<string | null>(null);
  const [floorPlanModalOpen, setFloorPlanModalOpen] = useState(false);
  const [placementModalOpen, setPlacementModalOpen] = useState(false);
  const [calibrateOpen, setCalibrateOpen] = useState(false);
  const [feasibilityOpen, setFeasibilityOpen] = useState(false);
  const [qcModalOpen, setQcModalOpen] = useState(false);
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [helpTopicId, setHelpTopicId] = useState<string | null>(null);
  const [tourOpen, setTourOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('tour') === '1') return true;
    if (navigator.webdriver) return false;
    return localStorage.getItem(ONBOARDING_TOUR_KEY) !== 'true';
  });
  const [mediaManagerOpen, setMediaManagerOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');
  const [saveStatus, setSaveStatus] = useState<'unsaved' | 'saving' | 'saved' | 'error'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [missingAssets, setMissingAssets] = useState<MissingProjectAsset[]>([]);
  const savedRevisionRef = useRef<number>(store.getState().revision);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [layoutPrefs, setLayoutPrefs] = useState<LayoutPrefs>(() => settings.layoutPrefs);
  const layoutPrefsRef = useRef<LayoutPrefs>(layoutPrefs);
  layoutPrefsRef.current = layoutPrefs;
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [walkthroughProgress, setWalkthroughProgress] = useState(0.28);
  const syncRef = useRef<LiveSyncClient | null>(null);
  const realWahanaRef = useRef<{ venue: Venue; buffers: LayerMeshBuffer[] } | null>(null);

  const updateLayoutPrefs = useCallback((patch: Partial<LayoutPrefs>) => {
    const prev = layoutPrefsRef.current;
    const next: LayoutPrefs = {
      ...prev,
      ...patch,
      leftWidthPx: Math.max(220, Math.min(440, Math.round(patch.leftWidthPx ?? prev.leftWidthPx))),
      rightWidthPx: Math.max(260, Math.min(480, Math.round(patch.rightWidthPx ?? prev.rightWidthPx))),
      dockHeightPx: Math.max(180, Math.min(460, Math.round(patch.dockHeightPx ?? prev.dockHeightPx))),
    };
    layoutPrefsRef.current = next;
    setLayoutPrefs(next);
    setSettings((s) => {
      const updated: VeldLuxSettings = { ...s, layoutPrefs: next };
      saveLocalSettings(updated);
      return updated;
    });
  }, []);

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);

  const startPanelResize = useCallback(
    (panel: 'left' | 'right' | 'dock', e: React.MouseEvent) => {
      e.preventDefault();
      resizeCleanupRef.current?.();
      const startX = e.clientX;
      const startY = e.clientY;
      const initLeft = layoutPrefsRef.current.leftWidthPx;
      const initRight = layoutPrefsRef.current.rightWidthPx;
      const initDock = layoutPrefsRef.current.dockHeightPx;

      const onMove = (ev: MouseEvent) => {
        if (panel === 'left') {
          updateLayoutPrefs({ leftWidthPx: initLeft + (ev.clientX - startX) });
        } else if (panel === 'right') {
          updateLayoutPrefs({ rightWidthPx: initRight - (ev.clientX - startX) });
        } else {
          updateLayoutPrefs({ dockHeightPx: initDock - (ev.clientY - startY) });
        }
      };
      const cleanup = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (resizeCleanupRef.current === cleanup) {
          resizeCleanupRef.current = null;
        }
      };
      const onUp = () => cleanup();
      resizeCleanupRef.current = cleanup;
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [updateLayoutPrefs],
  );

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

  // Subscribe to ProjectStore + LiveSync Bridge (never eagerly fetch sample FBX on boot)
  useEffect(() => {
    const unsub = store.subscribe((next) => setProject(next));
    const client = connectLiveSync(
      (remoteState) => store.applyRemoteState(remoteState),
      setMcpConnected,
      {
        getInitialProject: () => store.getState(),
        onSessionChange: setMcpSession,
      },
    );
    syncRef.current = client;

    return () => {
      unsub();
      client.close();
    };
  }, [store]);

  // Auto-hydrate 3D mesh buffers in the browser when MCP server loads a 3D venue via venue_load_3d_file
  const hydratedMcpVenuesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const venue = project.venue;
    if (!mcpConnected) return;
    if (venue.sourceKind !== 'fbx' && venue.sourceKind !== 'glb' && venue.sourceKind !== 'obj') return;
    if (hasVenueMeshBuffers(venue.id)) return;
    if (hydratedMcpVenuesRef.current.has(venue.id)) return;

    let cancelled = false;
    hydratedMcpVenuesRef.current.add(venue.id);

    (async () => {
      try {
        const headers: Record<string, string> = {};
        if (mcpSession?.token) {
          headers.Authorization = `Bearer ${mcpSession.token}`;
        }
        const url = `${resolveMcpApiBaseUrl()}/api/venue-asset?venueId=${encodeURIComponent(venue.id)}`;
        const res = await fetch(url, { headers });
        if (!res.ok || cancelled) {
          hydratedMcpVenuesRef.current.delete(venue.id);
          return;
        }
        const buf = await res.arrayBuffer();
        if (cancelled || buf.byteLength === 0) return;
        const headerName = res.headers.get('x-veldlux-filename');
        const fileName = headerName ? decodeURIComponent(headerName) : venue.fileName || 'venue.fbx';
        await loadVenueFrom3DAsset(buf, fileName, {
          venueId: venue.id,
          venueName: venue.name,
          forceScale: venue.scaleFactor > 0 ? venue.scaleFactor : undefined,
          ...(venue.calibration && venue.calibration.method !== 'auto'
            ? { upAxis: venue.calibration.upAxis }
            : {}),
        });
        if (!cancelled && store.getState().venue.id === venue.id) {
          // Trigger Viewport3D re-mount/refresh of registered mesh buffers without altering projectors/groups
          store.applyRemoteState({
            ...store.getState(),
            venue: { ...store.getState().venue },
          });
        }
      } catch {
        hydratedMcpVenuesRef.current.delete(venue.id);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mcpConnected, mcpSession?.token, project.venue.id, project.venue.sourceKind, project.venue.fileName, project.venue.name, project.venue.scaleFactor, store]);

  const loadMagicSplashSampleFbx = useCallback(
    async (expectedProjectId: string) => {
      try {
        if (realWahanaRef.current) {
          if (store.getState().id !== expectedProjectId) return;
          registerVenueMeshBuffers('venue-wahana', realWahanaRef.current.buffers);
          store.applyRemoteState({
            ...store.getState(),
            venue: realWahanaRef.current.venue,
          });
          store.dispatch({ type: 'DETECT_ALL_SURFACES' });
          syncRef.current?.syncSnapshot(store.getState());
          void syncRef.current?.uploadVenueMesh('venue-wahana', realWahanaRef.current.buffers);
          return;
        }
        const res = await fetch('/magic-splash/WAHANA_1.fbx');
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const realVenue = await loadVenueFrom3DAsset(buf, 'WAHANA (1).fbx', {
          venueId: 'venue-wahana',
          venueName: 'WAHANA Magic Splash — The Jungle',
          modelUrl: '/magic-splash/WAHANA_1.fbx',
        });
        const wahanaBuffers = getVenueMeshBuffers('venue-wahana');
        if (wahanaBuffers) {
          realWahanaRef.current = { venue: realVenue, buffers: wahanaBuffers };
        }
        if (store.getState().id === expectedProjectId && store.getState().venue.id === 'venue-wahana') {
          store.applyRemoteState({
            ...store.getState(),
            venue: realVenue,
          });
          store.dispatch({ type: 'DETECT_ALL_SURFACES' });
          syncRef.current?.syncSnapshot(store.getState());
          void syncRef.current?.uploadVenueMesh('venue-wahana', wahanaBuffers);
        }
      } catch {
        // Fallback analytic/BVH mesh remains active offline
      }
    },
    [store],
  );

  // Draw Floor / Calibrate produce content-addressed venue ids (`@f…` / `@c…`); keep the
  // MCP server BVH in sync on apply AND on undo/redo by re-uploading the registered buffers.
  const uploadedVersionedVenueRef = useRef<string | null>(null);
  useEffect(() => {
    const id = project.venue.id;
    const prev = uploadedVersionedVenueRef.current;
    uploadedVersionedVenueRef.current = id;
    if (prev === null || prev === id) return;
    if (!/@[cf][0-9a-z]+/.test(id) && !/@[cf][0-9a-z]+/.test(prev)) return;
    if (!hasVenueMeshBuffers(id)) return;
    void syncRef.current?.uploadVenueMesh(id);
  }, [project.venue.id]);

  // Cross-tab presence registry: publish active project snapshot so other tabs
  // never delete media still open or unsaved here; clean up on unload.
  useEffect(() => {
    publishTabPresence(project);
  }, [project]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      publishTabPresence(store.getState());
    }, 5000);
    const onUnload = () => clearTabPresence();
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
      clearTabPresence();
    };
  }, [store]);

  // Track unsaved changes whenever project.revision diverges from savedRevisionRef
  useEffect(() => {
    if (project.revision !== savedRevisionRef.current) {
      setSaveStatus((cur) => (cur === 'saving' ? cur : 'unsaved'));
    }
  }, [project.revision]);

  // Warn before closing tab if there are unsaved changes
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveStatus === 'unsaved') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveStatus]);

  const handleSaveProject = useCallback(async () => {
    const cur = store.getState();
    setSaveStatus('saving');
    setSaveError(null);
    try {
      const label = `Rev ${cur.revision}`;
      const summary = `${cur.projectors.length} proyektor · ${cur.groups.length} grup`;
      await saveProjectWithVersion(cur.id, cur.name, cur, label, summary);
      try {
        localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(cur));
      } catch {
        // localStorage quota is secondary to IndexedDB
      }
      savedRevisionRef.current = cur.revision;
      setSaveStatus(store.getState().revision === cur.revision ? 'saved' : 'unsaved');
      setLastSavedAt(Date.now());
      flashNotice(`Saved "${cur.name}" (${label})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSaveStatus('error');
      setSaveError(msg);
      flashNotice(`Gagal menyimpan proyek: ${msg}`);
    }
  }, [store, flashNotice]);

  const openSaveAsDialog = useCallback(() => {
    const cur = store.getState();
    setSaveAsName(`${cur.name} Copy`);
    setSaveAsOpen(true);
  }, [store]);

  const handleOpenValidatedSnapshot = useCallback(
    async (rawSnapshot: unknown, noticePrefix = 'Project opened') => {
      const check = validateProjectSnapshot(rawSnapshot);
      if (!check.ok) {
        flashNotice(`Snapshot tidak valid (${check.reason}). Proyek aktif tidak diubah.`);
        return;
      }
      const { project: rehydrated, missingAssets: missing } = await rehydrateProjectAssets(
        rawSnapshot as VeldLuxProject,
      );
      dispatch({ type: 'REPLACE_PROJECT', project: rehydrated });
      void syncRef.current?.uploadVenueMesh(rehydrated.venue.id);
      savedRevisionRef.current = store.getState().revision;
      setSaveStatus('saved');
      setMissingAssets(missing);
      if (missing.length > 0) {
        flashNotice(`${noticePrefix} — ${missing.length} aset lokal hilang, silakan Relink.`);
      } else {
        flashNotice(noticePrefix);
      }
    },
    [dispatch, flashNotice],
  );

  // Apply theme / language / density to DOM cleanly
  useEffect(() => {
    applySettingsToDocument(settings);
  }, [settings]);

  const handleUpdateSettings = useCallback(
    (next: VeldLuxSettings) => {
      setSettings(next);
      saveLocalSettings(next);
      setShowTrusses(next.viewportPrefs.showTrusses);
      setShowSoffits(next.viewportPrefs.showSoffits);
      setShowBeams(next.viewportPrefs.showBeams);
      setVisualMode(next.viewportPrefs.visualMode);
      setViewportBrightness(next.viewportPrefs.viewportBrightness);
      const curState = store.getState();
      if (curState.displayUnit !== next.displayUnit) {
        dispatch({ type: 'SET_DISPLAY_UNIT', unit: next.displayUnit });
      }
      if (curState.humanReferenceVisible !== next.viewportPrefs.humanReferenceVisible) {
        dispatch({
          type: 'SET_ENVIRONMENT',
          patch: { humanReferenceVisible: next.viewportPrefs.humanReferenceVisible },
        });
      }
    },
    [dispatch, store],
  );

  const handleVisualModeChange = useCallback(
    (mode: ViewportVisualMode) => {
      setVisualMode(mode);
      setSettings((prev) => {
        const next: VeldLuxSettings = {
          ...prev,
          viewportPrefs: { ...prev.viewportPrefs, visualMode: mode },
        };
        saveLocalSettings(next);
        return next;
      });
    },
    [],
  );

  const handleViewportBrightnessChange = useCallback(
    (val: number) => {
      const clamped = Math.max(0.4, Math.min(1.8, Math.round(val * 100) / 100));
      setViewportBrightness(clamped);
      setSettings((prev) => {
        const next: VeldLuxSettings = {
          ...prev,
          viewportPrefs: { ...prev.viewportPrefs, viewportBrightness: clamped },
        };
        saveLocalSettings(next);
        return next;
      });
    },
    [],
  );

  // Periodic Autosave when enabled in A05 Settings
  useEffect(() => {
    if (!settings.autosaveEnabled) return;
    const intervalMs = Math.max(15_000, settings.autosaveIntervalSec * 1000);
    const id = window.setInterval(() => {
      if (store.getState().revision !== savedRevisionRef.current) {
        void handleSaveProject();
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [settings.autosaveEnabled, settings.autosaveIntervalSec, store, handleSaveProject]);

  const focusInspectorPanel = useCallback(() => {
    const focusNow = (): boolean => {
      const panel = document.getElementById('inspector-panel');
      if (!panel) return false;
      const firstControl = panel.querySelector<HTMLElement>(
        'input:not([disabled]), select:not([disabled]), button:not([disabled]):not([data-testid="inspector-deselect-btn"])',
      );
      (firstControl ?? panel).focus();
      return true;
    };
    if (!layoutPrefsRef.current.rightCollapsed && focusNow()) {
      return;
    }
    updateLayoutPrefs({ rightCollapsed: false });
    window.requestAnimationFrame(() => {
      focusNow();
    });
  }, [updateLayoutPrefs]);

  const cycleProjector = useCallback(
    (dir: -1 | 1) => {
      const heads = store.getState().projectors;
      if (heads.length === 0) {
        flashNotice('No projectors in project yet');
        return;
      }
      const curIdx = heads.findIndex((p) => p.id === selectedId);
      const nextIdx =
        curIdx === -1
          ? dir === 1
            ? 0
            : heads.length - 1
          : (curIdx + dir + heads.length) % heads.length;
      const next = heads[nextIdx]!;
      setSelectedId(next.id);
      setSelectedLayerId(null);
      flashNotice(`Projector ${nextIdx + 1}/${heads.length}: ${next.name}`);
    },
    [store, selectedId, flashNotice],
  );

  // Global Studio Keyboard Shortcuts (`Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+S`, `Ctrl+Shift+S`, `[`/`]`, `I`, `Esc`)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!settings.shortcutsEnabled && e.key !== 'Escape') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (e.shiftKey) {
          openSaveAsDialog();
        } else {
          void handleSaveProject();
        }
      } else if (e.shiftKey && e.code === 'Backquote') {
        e.preventDefault();
        setDockExpanded((v) => !v);
      } else if (e.ctrlKey && e.key === '1') {
        // F-05 (A02): workspace mode is INDEPENDENT of camera. Ctrl+1 switches
        // only the camera to free-3d (legacy shortcut, preserved).
        e.preventDefault();
        dispatch({ type: 'SET_CAMERA_MODE', mode: 'free-3d' });
        flashNotice('Camera: Free 3D (Ctrl+1)');
      } else if (e.ctrlKey && e.key === '2') {
        e.preventDefault();
        dispatch({ type: 'SET_CAMERA_MODE', mode: 'walkthrough' });
        flashNotice('Camera: Walkthrough (Ctrl+2)');
      } else if (e.shiftKey && !e.ctrlKey && (e.key === '!' || e.code === 'Digit1')) {
        // F-05 (A02): Shift+1 = Design workspace (editing enabled).
        e.preventDefault();
        dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'design' });
        flashNotice('Design Workspace — editing enabled (Shift+1)');
      } else if (e.shiftKey && !e.ctrlKey && (e.key === '@' || e.code === 'Digit2')) {
        // F-05 (A02): Shift+2 = Simulate workspace (design edits locked).
        e.preventDefault();
        dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'simulate' });
        flashNotice('Simulate Workspace — design edits locked (Shift+2)');
      } else if (e.key === 'F1') {
        e.preventDefault();
        setHelpModalOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (
          projectsOpen ||
          settingsOpen ||
          saveAsOpen ||
          mediaManagerOpen ||
          floorPlanModalOpen ||
          placementModalOpen ||
          feasibilityOpen ||
          addProjectorOpen ||
          qcModalOpen ||
          mcpModalOpen ||
          helpModalOpen ||
          tourOpen ||
          Boolean(lensViewHeadId)
        ) {
          return;
        }
        let handled = false;
        if (measureMode) {
          setMeasureMode(false);
          handled = true;
        }
        if (pendingMountPoint) {
          setPendingMountPoint(null);
          handled = true;
        }
        if (viewportTool !== 'select') {
          setViewportTool('select');
          handled = true;
        }
        if (selectedLayerId) {
          setSelectedLayerId(null);
          handled = true;
        }
        if (store.getState().workspaceMode === 'simulate') {
          dispatch({ type: 'SET_WORKSPACE_MODE', mode: 'design' });
          handled = true;
        }
        if (store.getState().cameraMode === 'walkthrough') {
          dispatch({ type: 'SET_CAMERA_MODE', mode: 'free-3d' });
          handled = true;
        }
        if (!handled && selectedId !== null) {
          setSelectedId(null);
          flashNotice('Closed projector settings — Venue Studio');
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedLayerId) {
        if (store.getState().workspaceMode === 'simulate') {
          flashNotice('Simulate mode — switch to Design to delete 3D objects');
          return;
        }
        e.preventDefault();
        dispatch({ type: 'DELETE_VENUE_LAYER', layerId: selectedLayerId });
        setSelectedLayerId(null);
        flashNotice('Deleted 3D object (Ctrl+Z to undo)');
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedId &&
        (store.getState().scaleFigures ?? []).some((f) => f.id === selectedId)
      ) {
        if (store.getState().workspaceMode === 'simulate') {
          flashNotice('Simulate mode — switch to Design to delete scale figures');
          return;
        }
        e.preventDefault();
        dispatch({ type: 'DELETE_SCALE_FIGURE', id: selectedId });
        setSelectedId(null);
        flashNotice('Removed human scale figure (Ctrl+Z to undo)');
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedId &&
        findSceneItem(store.getState(), selectedId)
      ) {
        if (store.getState().workspaceMode === 'simulate') {
          flashNotice('Simulate mode — switch to Design to delete scene items');
          return;
        }
        e.preventDefault();
        const item = findSceneItem(store.getState(), selectedId)!;
        dispatch({ type: 'DELETE_SCENE_ITEMS', ids: [selectedId] });
        setSelectedId(null);
        flashNotice(`Deleted ${item.name} (Ctrl+Z to undo)`);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        const camByDigit: Record<string, [CameraMode, string]> = {
          '1': ['free-3d', 'Free 3D Orbit'],
          '2': ['top-ortho', 'Top Orthographic'],
          '3': ['front-ortho', 'Front Elevation'],
          '4': ['right-ortho', 'Right Elevation'],
          '5': ['left-ortho', 'Left Elevation'],
          '6': ['back-ortho', 'Back Elevation'],
          '7': ['drone', 'Drone Free-Fly (WASD + Q/E + Drag Look)'],
          '8': ['walkthrough', 'Visitor Walkthrough (1.65 m)'],
          '9': ['lens-pov', 'Projector Lens POV'],
          '0': ['section', 'Section Elevation'],
        };
        if (camByDigit[e.key]) {
          const [mode, label] = camByDigit[e.key]!;
          e.preventDefault();
          dispatch({ type: 'SET_CAMERA_MODE', mode });
          flashNotice(`View: ${label}`);
        } else if (e.key === '[') {
          e.preventDefault();
          cycleProjector(-1);
        } else if (e.key === ']') {
          e.preventDefault();
          cycleProjector(1);
        } else if (lower === 'i') {
          e.preventDefault();
          focusInspectorPanel();
        } else if (lower === 'v') {
          e.preventDefault();
          const nextMode: CameraMode =
            store.getState().cameraMode === 'drone' ? 'free-3d' : 'drone';
          dispatch({ type: 'SET_CAMERA_MODE', mode: nextMode });
          flashNotice(
            nextMode === 'drone'
              ? 'View: Drone Free-Fly (WASD + Q/E + Drag Look)'
              : 'View: Free 3D Orbit',
          );
        } else if (lower === 'p') {
          e.preventDefault();
          dispatch({ type: 'SET_CAMERA_MODE', mode: 'lens-pov' });
          flashNotice('View: Projector Lens POV');
        } else if (lower === 'f') {
          e.preventDefault();
          setFocusSelectedTick((n) => n + 1);
        } else if (lower === 'g') {
          e.preventDefault();
          setGizmoMode('translate');
          flashNotice('Gizmo: Move / Translate (G)');
        } else if (lower === 'r') {
          e.preventDefault();
          setGizmoMode('rotate');
          flashNotice('Gizmo: Rotate Pitch / Yaw / Roll (R)');
        } else if (lower === 't') {
          e.preventDefault();
          setGizmoMode('aim');
          flashNotice('Gizmo: Surface Aim Target (T)');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    handleUndo,
    handleRedo,
    handleSaveProject,
    openSaveAsDialog,
    measureMode,
    projectsOpen,
    settingsOpen,
    saveAsOpen,
    mediaManagerOpen,
    floorPlanModalOpen,
    placementModalOpen,
    feasibilityOpen,
    addProjectorOpen,
    qcModalOpen,
    mcpModalOpen,
    lensViewHeadId,
    dispatch,
    store,
    flashNotice,
    settings.shortcutsEnabled,
    selectedLayerId,
    selectedId,
    viewportTool,
    pendingMountPoint,
    cycleProjector,
    focusInspectorPanel,
  ]);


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

  /**
   * Import a 3D model. When `relinkVenueId` is provided (relink banner flow),
   * the parsed venue KEEPS the saved venue identity and preserved metadata
   * (floorPlan, trusses/soffits, reflectance, scaleVerification) so relinking a
   * missing asset never silently replaces the venue the user just opened.
   */
  const handleImport3DModel = async (file: File, relinkVenueId?: string): Promise<boolean> => {
    if (store.getState().workspaceMode === 'simulate') {
      flashNotice('Simulate mode — switch to Design to import 3D venues');
      return false;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'dwg') {
      setImportBanner({
        status: 'loading',
        fileName: file.name,
        message: `Mengonversi "${file.name}" via LibreDWG ke denah DXF…`,
        onDismiss: () => setImportBanner(null),
      });
      try {
        const form = new FormData();
        form.append('file', file);
        const res = await fetch(`${resolveMcpApiBaseUrl()}/api/cad/dwg-to-dxf`, {
          method: 'POST',
          headers: syncRef.current?.getAuthHeaders(),
          body: form,
        });
        const payload = (await res.json()) as {
          ok?: boolean;
          dxfText?: string;
          error?: string;
        };
        if (!res.ok || !payload.ok || !payload.dxfText) {
          const msg =
            payload.error ??
            'Binary .dwg requires conversion to .dxf (ASCII CAD) or LibreDWG MCP bridge (/api/cad/dwg-to-dxf unavailable here).';
          setImportBanner({
            status: 'warning',
            fileName: file.name,
            message: msg,
            onDismiss: () => setImportBanner(null),
          });
          flashNotice(msg);
          return false;
        }
        setImportBanner(null);
        setFloorPlanDxfPrefill({
          dxfText: payload.dxfText,
          venueName: `DWG — ${file.name.replace(/\.[^.]+$/, '')}`,
        });
        setFloorPlanModalOpen(true);
        flashNotice(`Converted "${file.name}" — review CAD layers & click Extrude`);
        return true;
      } catch (err) {
        const msg = `Binary .dwg requires conversion to .dxf (ASCII CAD) — server konverter DWG offline (${err instanceof Error ? err.message : String(err)}).`;
        setImportBanner({
          status: 'warning',
          fileName: file.name,
          message: msg,
          onDismiss: () => setImportBanner(null),
        });
        flashNotice(msg);
        return false;
      }
    }

    setImportBanner({
      status: 'loading',
      fileName: file.name,
      message: `Parsing "${file.name}" into 1:1 Y-up meter venue…`,
      onDismiss: () => setImportBanner(null),
    });

    try {
      const buf = await file.arrayBuffer();
      let modelUrl: string | undefined;
      try {
        const meta = await saveMediaAsset(file);
        modelUrl = toMediaLibraryRef(meta.id);
      } catch {
        // Fallback to RAM-only if media DB is unavailable
      }

      const buildParsedVenue = async (
        forceScale?: number,
        upAxis?: 'Y' | 'Z',
      ): Promise<Venue> => {
        if (ext === 'dxf') {
          const text = new TextDecoder().decode(buf);
          const spec = parseDxfToFloorPlan(
            text,
            forceScale !== undefined ? { unitScaleM: forceScale } : undefined,
          );
          return extrudeVenueFromFloorPlan(spec, {
            venueId: `venue-dxf-${Date.now().toString(36)}`,
            venueName: file.name.replace(/\.[^.]+$/, ''),
          });
        }
        const loadOpts: Parameters<typeof loadVenueFrom3DAsset>[2] & { upAxis?: 'Y' | 'Z' } = {
          modelUrl,
          ...(forceScale !== undefined ? { forceScale } : {}),
          ...(upAxis !== undefined ? { upAxis } : {}),
        };
        return loadVenueFrom3DAsset(buf, file.name, loadOpts);
      };

      const parsed = await buildParsedVenue();
      lastImportRef.current = { bytes: buf, fileName: file.name, modelUrl };
      let currentScaleFactor: number | undefined = parsed.scaleFactor;
      let currentSourceUnit: Venue['sourceUnit'] = parsed.sourceUnit;
      let currentUpAxis: 'Y' | 'Z' = 'Y';

      if (relinkVenueId) {
        const cur = store.getState().venue;
        if (cur.id === relinkVenueId) {
          const relinkBufs = getVenueMeshBuffers(parsed.id);
          if (relinkBufs) registerVenueMeshBuffers(cur.id, relinkBufs);
          // Preserve saved identity + metadata; take only fresh geometry.
          const mergedVenue: Venue = {
            ...cur,
            layers: parsed.layers,
            bounds: parsed.bounds,
            sourceKind: parsed.sourceKind,
            modelUrl: modelUrl ?? cur.modelUrl,
          };
          dispatch({ type: 'SET_VENUE', venue: mergedVenue });
          void syncRef.current?.uploadVenueMesh(mergedVenue.id, relinkBufs);
          setImportBanner(null);
          setFitCameraTick((n) => n + 1);
          flashNotice(
            `Venue "${cur.name}" berhasil direlink ke "${file.name}" — floorPlan, truss, dan pengaturan tetap dipertahankan`,
          );
          return true;
        }
        setImportBanner(null);
        flashNotice(
          `Venue aktif berubah saat relink (LiveSync/edit). Model tersimpan di Media Library; buka proyek lagi lalu Relink ulang.`,
        );
        return false;
      }

      dispatch({ type: 'SET_VENUE', venue: parsed });
      void syncRef.current?.uploadVenueMesh(parsed.id);
      setFitCameraTick((n) => n + 1);
      const sx = (parsed.bounds.max.x - parsed.bounds.min.x).toFixed(1);
      const sy = (parsed.bounds.max.y - parsed.bounds.min.y).toFixed(1);
      const sz = (parsed.bounds.max.z - parsed.bounds.min.z).toFixed(1);
      const bannerMsg = `Loaded Y-up venue (${sx}×${sz}×${sy} m, scale ${parsed.scaleFactor}× ${parsed.sourceUnit}).`;
      setImportBanner({
        status: 'success',
        fileName: file.name,
        message: bannerMsg,
        scaleFactor: parsed.scaleFactor,
        sourceUnit: parsed.sourceUnit,
        upAxis: currentUpAxis,
        onAdjustScale: async (scaleFactor, sourceUnit) => {
          if (store.getState().workspaceMode === 'simulate') {
            flashNotice('Simulate mode — switch to Design to adjust venue scale');
            return;
          }
          try {
            currentScaleFactor = scaleFactor;
            currentSourceUnit = sourceUnit;
            const reParsed = await buildParsedVenue(scaleFactor, currentUpAxis);
            dispatch({
              type: 'SET_VENUE',
              venue: { ...reParsed, sourceUnit, scaleFactor },
            });
            void syncRef.current?.uploadVenueMesh(reParsed.id);
            setFitCameraTick((n) => n + 1);
            const rx = (reParsed.bounds.max.x - reParsed.bounds.min.x).toFixed(1);
            const ry = (reParsed.bounds.max.y - reParsed.bounds.min.y).toFixed(1);
            const rz = (reParsed.bounds.max.z - reParsed.bounds.min.z).toFixed(1);
            setImportBanner((prev) =>
              prev
                ? {
                    ...prev,
                    scaleFactor,
                    sourceUnit,
                    upAxis: currentUpAxis,
                    message: `Re-scaled to ${sourceUnit} (${scaleFactor}×, ${currentUpAxis}-up): ${rx}×${rz}×${ry} m.`,
                  }
                : null,
            );
          } catch (err) {
            flashNotice(`Re-scale failed: ${String(err)}`);
          }
        },
        onAdjustUpAxis:
          ext === 'dxf'
            ? undefined
            : async (nextUpAxis) => {
                if (store.getState().workspaceMode === 'simulate') {
                  flashNotice('Simulate mode — switch to Design to adjust venue orientation');
                  return;
                }
                try {
                  currentUpAxis = nextUpAxis;
                  const reParsed = await buildParsedVenue(currentScaleFactor, nextUpAxis);
                  dispatch({
                    type: 'SET_VENUE',
                    venue: {
                      ...reParsed,
                      sourceUnit: currentSourceUnit,
                      scaleFactor: currentScaleFactor ?? reParsed.scaleFactor,
                    },
                  });
                  void syncRef.current?.uploadVenueMesh(reParsed.id);
                  setFitCameraTick((n) => n + 1);
                  const rx = (reParsed.bounds.max.x - reParsed.bounds.min.x).toFixed(1);
                  const ry = (reParsed.bounds.max.y - reParsed.bounds.min.y).toFixed(1);
                  const rz = (reParsed.bounds.max.z - reParsed.bounds.min.z).toFixed(1);
                  setImportBanner((prev) =>
                    prev
                      ? {
                          ...prev,
                          upAxis: nextUpAxis,
                          message: `Oriented as ${nextUpAxis}-up (${currentSourceUnit}, ${currentScaleFactor ?? reParsed.scaleFactor}×): ${rx}×${rz}×${ry} m.`,
                        }
                      : null,
                  );
                } catch (err) {
                  flashNotice(`Up-axis update failed: ${String(err)}`);
                }
              },
        onDismiss: () => setImportBanner(null),
      });
      flashNotice(`Loaded 3D Venue "${file.name}" (scale ${parsed.scaleFactor}×)`);
      return true;
    } catch (err) {
      const msg = `Failed to parse 3D model "${file.name}": ${err instanceof Error ? err.message : String(err)}`;
      setImportBanner({
        status: 'error',
        fileName: file.name,
        message: msg,
        onDismiss: () => setImportBanner(null),
      });
      flashNotice(msg);
      return false;
    }
  };

  const handleImportFlx = async (file: File) => {
    try {
      let raw: Record<string, unknown>;
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      const isZipMagic = head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b;
      if (isZipMagic || file.name.toLowerCase().endsWith('.zip')) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const extracted = extractHandoffProjectSnapshot(buf);
        if (!extracted) {
          flashNotice(`Invalid or missing project.json in "${file.name}"`);
          return;
        }
        raw = extracted;
      } else {
        const txt = await file.text();
        raw = JSON.parse(txt) as Record<string, unknown>;
      }
      if (raw.version === '2.0' && raw.venue && raw.projectors) {
        await handleOpenValidatedSnapshot(raw, `Opened PrismLux 2.0 project "${file.name}"`);
      } else {
        const converted = importFlxJson(raw, project.venue);
        const rehydr = await rehydrateProjectAssets(converted);
        dispatch({ type: 'REPLACE_PROJECT', project: rehydr.project });
        void syncRef.current?.uploadVenueMesh(rehydr.project.venue.id);
        savedRevisionRef.current = store.getState().revision;
        setSaveStatus('saved');
        setMissingAssets(rehydr.missingAssets);
        flashNotice(`Imported project from "${file.name}" (${rehydr.project.projectors.length} projectors)`);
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

  const handleViewportToolChange = (nextTool: ViewportInteractionTool) => {
    setViewportTool(nextTool);
    setPendingMountPoint(null);
    if (nextTool === 'measure') {
      setMeasureMode(true);
      setMeasurePts({ p1: null, p2: null });
    } else if (measureMode) {
      setMeasureMode(false);
    }
  };

  const handlePickSurfaceAction = (pick: SurfacePickEvent) => {
    const cur = store.getState();
    if (cur.workspaceMode === 'simulate') {
      flashNotice('Simulate mode — switch to Design to edit targets or place projectors');
      return;
    }
    const tool = measureMode ? 'measure' : viewportTool;
    if (tool === 'pick-target') {
      const res = toggleSurfaceTargetFromPick(cur.venue, cur.targetPartitions ?? [], pick);
      dispatch({ type: 'SET_TARGET_PARTITIONS', partitions: res.partitions });
      flashNotice(
        res.enabled
          ? `Surface target enabled (${res.toggledId})`
          : `Surface target disabled (${res.toggledId})`,
      );
      return;
    }
    if (tool === 'place-1click') {
      const head = createProjectorAtSurfacePick(cur.venue, pick, {
        specId: placeSpecId,
        existingCount: cur.projectors.length,
      });
      dispatch({ type: 'ADD_PROJECTOR', projectors: [head] });
      setSelectedId(head.id);
      setSelectedLayerId(null);
      flashNotice(`Placed ${head.name} aiming at ${head.targetSurface ?? pick.layerId}`);
      return;
    }
    if (tool === 'place-2click') {
      if (!pendingMountPoint) {
        setPendingMountPoint(pick.point);
        flashNotice('Mount point set — now click target wall or floor to aim');
        return;
      }
      const head = createProjectorAtSurfacePick(cur.venue, pick, {
        specId: placeSpecId,
        mountPoint: pendingMountPoint,
        existingCount: cur.projectors.length,
      });
      dispatch({ type: 'ADD_PROJECTOR', projectors: [head] });
      setPendingMountPoint(null);
      setSelectedId(head.id);
      setSelectedLayerId(null);
      flashNotice(`Placed ${head.name} from mount point -> target`);
    }
  };

  const handleToggleLayerTarget = (layerId: string) => {
    const cur = store.getState();
    if (cur.workspaceMode === 'simulate') {
      flashNotice('Simulate mode — switch to Design to toggle targets');
      return;
    }
    const base =
      cur.targetPartitions && cur.targetPartitions.length > 0
        ? cur.targetPartitions
        : extractVenueTargetPartitions(cur.venue);
    const matching = base.filter((p) => p.layerId === layerId);
    if (matching.length === 0) {
      flashNotice(`No projectable surface partitions extracted for ${layerId}`);
      return;
    }
    const anyEnabled = matching.some((p) => p.enabled);
    const next = base.map((p) => (p.layerId === layerId ? { ...p, enabled: !anyEnabled } : p));
    dispatch({ type: 'SET_TARGET_PARTITIONS', partitions: next });
    flashNotice(!anyEnabled ? `Marked ${layerId} as projection target` : `Unmarked ${layerId} target`);
  };

  const handleDeleteVenueLayer = (layerId: string) => {
    if (store.getState().workspaceMode === 'simulate') {
      flashNotice('Simulate mode — switch to Design to delete 3D objects');
      return;
    }
    dispatch({ type: 'DELETE_VENUE_LAYER', layerId });
    if (selectedLayerId === layerId) setSelectedLayerId(null);
    flashNotice('Deleted 3D object (Ctrl+Z or Restore in Scene Layers to undo)');
  };

  const handleAddScaleFigure = useCallback(
    (kind: ScaleFigure['kind'] = 'adult') => {
      const cur = store.getState();
      if (cur.workspaceMode === 'simulate') {
        flashNotice('Simulate mode — switch to Design to place human scale figures');
        return;
      }
      const existing = cur.scaleFigures ?? [];
      const zones = resolveVenueFloorZones(cur.venue);
      const b = cur.venue.bounds;
      let px = (b.min.x + b.max.x) * 0.5;
      let pz = (b.min.z + b.max.z) * 0.5;
      let baseFloorY = b.min.y;
      let defaultYawDeg = 0;
      if (zones.length > 0) {
        const z = zones[existing.length % zones.length]!;
        px = (z.minX + z.maxX) * 0.5;
        pz = (z.minZ + z.maxZ) * 0.5;
        if (z.floorY !== undefined) baseFloorY = z.floorY;
        if (z.maxX - z.minX > z.maxZ - z.minZ) defaultYawDeg = -90;
      }
      const offsetIdx = existing.length;
      px = Math.round((px + ((offsetIdx % 3) - 1) * 0.85) * 100) / 100;
      pz = Math.round((pz + (Math.floor(offsetIdx / 3) % 3) * 0.85) * 100) / 100;
      const floorHit = raycastVenue(
        { x: px, y: Math.min(b.max.y - 0.1, baseFloorY + 2.6), z: pz },
        { x: 0, y: -1, z: 0 },
        cur.venue,
        ['receiver'],
      );
      const snappedY =
        floorHit.hit && floorHit.hitNormal.y > 0.5 ? floorHit.hitPoint.y : baseFloorY;
      const py = Math.round(snappedY * 100) / 100;
      const heightM = kind === 'child' ? 1.2 : 1.72;
      const id = `person-${Date.now().toString(36).slice(-4)}-${offsetIdx + 1}`;
      const fig: ScaleFigure = {
        id,
        name: `${kind === 'child' ? 'Child' : 'Visitor'} ${offsetIdx + 1}`,
        kind,
        heightM,
        position: { x: px, y: py, z: pz },
        yawDeg: defaultYawDeg,
      };
      dispatch({ type: 'UPSERT_SCALE_FIGURES', figures: [fig] });
      setSelectedId(id);
      setSelectedLayerId(null);
      setGizmoMode('translate');
      flashNotice(`Added ${fig.name} (${heightM.toFixed(2)} m) — drag gizmo to reposition`);
    },
    [dispatch, flashNotice, store],
  );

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
          position: { x: cx, y: kind === 'fog' || kind === 'hazer' ? 0.35 : 3.8, z: cz },
          target: { x: cx, y: 0.1, z: cz - 1.5 },
        },
      ],
    });
    setSelectedId(id);
  };

  /** "+ Perangkat": catalog model (specId, default DMX mode) + sequential auto-patch, one undo step. */
  const handleAddCatalogFixture = (pick: CatalogFixturePick) => {
    if (project.workspaceMode === 'simulate') return;
    const b = project.venue.bounds;
    const n = project.fixtures.length;
    const cx = Math.round(((b.min.x + b.max.x) / 2 + (n % 6) * 0.6 - 1.5) * 10) / 10;
    const cz = Math.round(((b.min.z + b.max.z) / 2) * 10) / 10;
    const fields = fixtureFieldsFromCatalog(pick.specId, pick.kind);
    const kind = fields.kind;
    const id = `fx-${kind}-${Date.now().toString(36).slice(-5)}`;
    const base = (fields.name ?? pick.name).trim();
    const sameModel = project.fixtures.filter((f) => (pick.specId ? f.specId === pick.specId : f.kind === kind && !f.specId)).length;
    const low = kind === 'fog' || kind === 'hazer' || kind === 'speaker';
    const fixture = hydrateStageFixture({
      ...fields,
      id,
      kind,
      name: `${base} ${sameModel + 1}`,
      power: true,
      position: { x: cx, y: low ? (kind === 'speaker' ? 1.8 : 0.35) : 3.8, z: cz },
      target: { x: cx, y: 0.1, z: cz - 1.5 },
    } as StageFixture);
    const patched = withAutoPatch(store.getState(), fixture);
    dispatch({ type: 'UPSERT_FIXTURES', fixtures: [patched] });
    setSelectedId(id);
    setSelectedLayerId(null);
    flashNotice(
      patched.dmxUniverse != null && patched.dmxAddress != null
        ? `Added ${patched.name} — auto-patch DMX U${patched.dmxUniverse}.${patched.dmxAddress}`
        : `Added ${patched.name}`,
    );
  };

  const handleAddControlDevice = (pick: { kind: ControlPowerKind; specId: string; name: string }) => {
    if (project.workspaceMode === 'simulate') return;
    const b = project.venue.bounds;
    const count = (project.controlDevices ?? []).length;
    const cx = Math.round(((b.min.x + b.max.x) / 2 + count * 0.8) * 10) / 10;
    const cz = Math.round((b.max.z - 1) * 10) / 10;
    const id = `cp-${pick.kind}-${Date.now().toString(36).slice(-5)}`;
    const sameModel = (project.controlDevices ?? []).filter((d) => d.specId === pick.specId).length;
    const device: ControlPowerDevice = {
      id,
      name: `${pick.name} ${sameModel + 1}`,
      kind: pick.kind,
      specId: pick.specId,
      position: { x: cx, y: pick.kind === 'lighting-console' ? 0.9 : 0.2, z: cz },
      power: true,
      ...(defaultPortUniverses(pick) ? { portUniverses: defaultPortUniverses(pick) } : {}),
    };
    dispatch({ type: 'UPSERT_CONTROL_DEVICES', devices: [device] });
    setSelectedId(id);
    setSelectedLayerId(null);
    flashNotice(`Added ${device.name}`);
  };

  const handleAddQuickLedWall = (specId?: string, name?: string) => {
    const idx = (project.ledWalls ?? []).length + 1;
    const id = `led-${Date.now().toString(36)}-${idx}`;
    dispatch({
      type: 'UPSERT_LED_WALLS',
      ledWalls: [
        {
          id,
          name: name ? `${name} ${idx}` : `LED Wall ${idx}`,
          specId: specId ?? DEFAULT_LED_CABINET_ID,
          cols: 4,
          rows: 3,
          origin: { x: 0, y: 0, z: 0 },
          rotationDeg: 0,
          processorCount: 1,
          power: true,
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
    <div className="flex h-screen w-screen flex-col gap-1.5 overflow-hidden bg-[#0C0D10] p-1.5 text-[#F5F6FA]">
      {/* WCAG 2.4.1 Bypass Blocks — keyboard skip links directly to Projector Settings, 3D Viewport, and Scene Layers */}
      <nav aria-label="Skip navigation">
        <a
          href="#inspector-panel"
          className="skip-link"
          onClick={(e) => {
            e.preventDefault();
            focusInspectorPanel();
          }}
        >
          Skip to Projector &amp; Venue Settings
        </a>
        <a
          href="#main-viewport"
          className="skip-link"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('main-viewport')?.focus();
          }}
        >
          Skip to 3D Viewport
        </a>
        <a
          href="#scene-layers-panel"
          className="skip-link"
          onClick={(e) => {
            e.preventDefault();
            const existing = document.getElementById('scene-layers-panel');
            if (!layoutPrefsRef.current.leftCollapsed && existing) {
              existing.focus();
              return;
            }
            updateLayoutPrefs({ leftCollapsed: false });
            window.requestAnimationFrame(() => {
              document.getElementById('scene-layers-panel')?.focus();
            });
          }}
        >
          Skip to Scene Layers &amp; Projectors
        </a>
      </nav>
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
          const next = !measureMode;
          setMeasureMode(next);
          setMeasurePts({ p1: null, p2: null });
          setViewportTool(next ? 'measure' : 'select');
          setPendingMountPoint(null);
        }}
        onToggleHeatmap={() => setHeatmapOpen((h) => !h)}
        onOpenFloorPlanStudio={() => setFloorPlanModalOpen(true)}
        onOpenPlacementTool={() => setPlacementModalOpen(true)}
        onOpenFeasibilityPlanner={() => setFeasibilityOpen(true)}
        onOpenAddProjector={() => setAddProjectorOpen(true)}
        onOpenQcModal={() => setQcModalOpen(true)}
        onOpenMcpModal={() => setMcpModalOpen(true)}
        onImport3DModel={handleImport3DModel}
        onImportFlx={handleImportFlx}
        onSaveLocal={() => {
          localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(project));
          flashNotice('Saved project snapshot locally');
        }}
        onOpenProjects={() => setProjectsOpen(true)}
        onSaveToProjects={() => void handleSaveProject()}
        onSaveAs={openSaveAsDialog}
        saveStatus={saveStatus}
        lastSavedAt={lastSavedAt}
        saveError={saveError}
        onRevertLocal={async () => {
          try {
            const fromDb = await loadProject(project.id);
            if (fromDb) {
              await handleOpenValidatedSnapshot(fromDb.snapshot, `Reverted "${project.name}" to saved`);
              return;
            }
            const saved = localStorage.getItem(LOCAL_DRAFT_KEY);
            if (saved) {
              await handleOpenValidatedSnapshot(JSON.parse(saved), 'Reverted to local snapshot');
            } else {
              flashNotice('Belum ada snapshot tersimpan untuk proyek ini');
            }
          } catch (err) {
            flashNotice(`Gagal revert: ${err instanceof Error ? err.message : String(err)}`);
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
        onExportHandoffZip={() => {
          const { zipBytes, revision } = exportHandoffZipBytes(project, undefined, {
            printScale: settings.exportDefaults.printScale,
          });
          downloadBinary(`${project.id}-handoff-${revision}.zip`, zipBytes, 'application/zip');
          flashNotice(`Exported offline Handoff ZIP (${revision})`);
        }}
        onExportPlanSvg={() => {
          const { planSvg, revision } = exportPlanSvg(project, undefined, {
            printScale: settings.exportDefaults.printScale,
          });
          downloadBinary(`${project.id}-plan-a3-${revision}.svg`, planSvg, 'image/svg+xml;charset=utf-8');
          flashNotice(`Exported A3 Scaled Plan SVG (1:${settings.exportDefaults.printScale}, ${revision})`);
        }}
        onExportRiderTxt={() => {
          const { riderText, revision } = exportRiderText(project);
          downloadBinary(`${project.id}-rider-a4-${revision}.txt`, riderText, 'text/plain;charset=utf-8');
          flashNotice(`Exported A4 Rider TXT (${revision})`);
        }}
        onExportRiderPdf={() => {
          const { pdfBytes, revision } = exportRiderPdfBytes(project);
          downloadBinary(`${project.id}-rider-a4-${revision}.pdf`, pdfBytes, 'application/pdf');
          flashNotice(`Exported A4 Technical Rider PDF (${revision})`);
        }}
        onExportPlanPdf={() => {
          const { pdfBytes, revision } = exportPlanPdfBytes(project, undefined, {
            printScale: settings.exportDefaults.printScale,
          });
          downloadBinary(`${project.id}-plan-a3-${revision}.pdf`, pdfBytes, 'application/pdf');
          flashNotice(`Exported A3 Scaled Engineering Plan PDF (1:${settings.exportDefaults.printScale}, ${revision})`);
        }}
        onEnable1to1={() => dispatch({ type: 'ENABLE_CALIBRATION_1TO1' })}
        onWorkspaceMode={(mode) => dispatch({ type: 'SET_WORKSPACE_MODE', mode })}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenHelp={() => {
          setHelpTopicId(null);
          setHelpModalOpen(true);
        }}
        activeProfileLabel={profiles.find((p) => p.active)?.displayName?.split(' ')[0] ?? 'Profile'}
      />

      <div className="flex min-h-0 flex-1 gap-1.5 overflow-hidden">
        <LeftToolRail
          viewportTool={viewportTool}
          onChangeViewportTool={handleViewportToolChange}
          gizmoMode={gizmoMode}
          onChangeGizmoMode={setGizmoMode}
          measureMode={measureMode}
          onToggleMeasure={() => {
            const next = !measureMode;
            setMeasureMode(next);
            setMeasurePts({ p1: null, p2: null });
            setViewportTool(next ? 'measure' : 'select');
            setPendingMountPoint(null);
          }}
          heatmapOpen={heatmapOpen}
          onToggleHeatmap={() => setHeatmapOpen((h) => !h)}
          calibration1to1={project.projectors.some((p) => p.mediaMode === 'calibration-1to1')}
          onToggleCalibration1to1={() => dispatch({ type: 'ENABLE_CALIBRATION_1TO1' })}
          onOpenAddProjector={() => setAddProjectorOpen(true)}
          onOpenFloorPlan={() => setFloorPlanModalOpen(true)}
          onOpenAutoPlace={() => setPlacementModalOpen(true)}
          onAddScaleFigure={handleAddScaleFigure}
          onOpenMedia={() => setMediaManagerOpen(true)}
          calibrateOpen={calibrateOpen}
          onToggleCalibrate={() => setCalibrateOpen((v) => !v)}
        />
        {layoutPrefs.leftCollapsed ? (
          <div className="flex w-8 shrink-0 flex-col items-center rounded-2xl border border-white/[0.09] bg-[#15171C]/92 py-2 backdrop-blur-md">
            <button
              type="button"
              data-testid="toggle-left-panel"
              onClick={() => updateLayoutPrefs({ leftCollapsed: false })}
              title="Expand Scene Layers panel"
              aria-label="Expand Scene Layers panel"
              className="rounded-lg px-1.5 py-2 text-[11px] font-bold text-[#A6ABB8] transition hover:bg-white/[0.08] hover:text-[#FF7849]"
            >
              »
            </button>
          </div>
        ) : (
          <>
            <LayersPanel
              project={project}
              selectedId={selectedLayerId ?? selectedId}
              widthPx={layoutPrefs.leftWidthPx}
              onSelect={(id) => {
                if (project.venue.layers.some((l) => l.id === id)) {
                  setSelectedLayerId(id);
                  setSelectedId(null);
                } else {
                  setSelectedId(id);
                  setSelectedLayerId(null);
                }
              }}
              onToggleLayer={(layerId, visible) =>
                dispatch({ type: 'TOGGLE_LAYER_VISIBILITY', layerId, visible })
              }
              onIsolateLayer={(layerId) => dispatch({ type: 'ISOLATE_LAYER', layerId })}
              onSetLayerRole={(layerId, role) => dispatch({ type: 'SET_LAYER_ROLE', layerId, role })}
              onDeleteLayer={handleDeleteVenueLayer}
              onRestoreLayer={(layerId) => dispatch({ type: 'RESTORE_VENUE_LAYER', layerId })}
              onRestoreAllLayers={() => dispatch({ type: 'RESTORE_ALL_VENUE_LAYERS' })}
              onUpdateGroup={(grp) => dispatch({ type: 'UPSERT_GROUPS', groups: [grp] })}
              onCreateGroupFromSelection={(name, ids, orientation = 'custom', color = '#22d3ee', role) => {
                const current = store.getState();
                const groupIds = new Set(current.groups.map((g) => g.id));
                const projectorIds = ids.filter((id) => current.projectors.some((p) => p.id === id));
                const childGroupIds = ids.filter((id) => groupIds.has(id));
                const groupId = `grp-${Date.now().toString(36).slice(-5)}`;
                dispatch({
                  type: 'CREATE_GROUP_FROM_SELECTION',
                  groupId,
                  name,
                  orientation,
                  color,
                  projectorIds,
                  itemIds: ids.filter((id) => !projectorIds.includes(id) && !groupIds.has(id)),
                  blendEnabled: false,
                  role: role ?? (childGroupIds.length > 0 ? 'folder' : undefined),
                });
                for (const gid of childGroupIds) dispatch({ type: 'MOVE_GROUP', groupId: gid, targetParentId: groupId });
              }}
              onCreateFolder={(name, parentId) =>
                dispatch({ type: 'CREATE_FOLDER', groupId: `fld-${Date.now().toString(36).slice(-5)}`, name, parentId })
              }
              onMoveGroupToGroup={(groupId, targetParentId) => dispatch({ type: 'MOVE_GROUP', groupId, targetParentId })}
              onUndo={handleUndo}
              onAddQuickFixture={handleAddQuickFixture}
              onAddCatalogFixture={handleAddCatalogFixture}
              onAddControlDevice={handleAddControlDevice}
              onAddLedWall={handleAddQuickLedWall}
              onRenameItem={(id, name) => dispatch({ type: 'RENAME_SCENE_ITEM', id, name })}
              onDuplicateItems={(ids) => {
                const newIds = planDuplicateSceneItemIds(store.getState(), ids);
                dispatch({ type: 'DUPLICATE_SCENE_ITEMS', ids, newIds });
                if (newIds[0]) {
                  setSelectedId(newIds[0]);
                  setSelectedLayerId(null);
                }
              }}
              onDeleteItems={(ids) => {
                dispatch({ type: 'DELETE_SCENE_ITEMS', ids });
                if (selectedId && ids.includes(selectedId)) setSelectedId(null);
              }}
              onSetItemFlags={(ids, flags) =>
                dispatch({ type: 'SET_SCENE_ITEM_FLAGS', ids, ...flags })
              }
              onSetItemsGroup={(ids, groupId) =>
                dispatch({ type: 'SET_SCENE_ITEMS_GROUP', ids, groupId })
              }
              onCreateEmptyGroup={(name) =>
                dispatch({
                  type: 'CREATE_GROUP_FROM_SELECTION',
                  groupId: `grp-${Date.now().toString(36).slice(-4)}`,
                  name,
                  orientation: 'custom',
                  color: '#c084fc',
                  projectorIds: [],
                  blendEnabled: false,
                })
              }
              onDeleteGroup={(groupId) => dispatch({ type: 'DELETE_GROUP', groupId })}
              onOpenAddProjector={(specId) => {
                setAddProjectorSpecId(specId);
                setAddProjectorOpen(true);
              }}
              onImport3DFile={(file) => void handleImport3DModel(file)}
              onUngroupProjectors={(projectorIds) => dispatch({ type: 'UNGROUP_PROJECTORS', projectorIds })}
              onRemoveGroupMembers={(groupId, projectorIds) =>
                dispatch({ type: 'REMOVE_GROUP_MEMBERS', groupId, projectorIds })
              }
              onReorderGroupMembers={(groupId, orderedProjectorIds) =>
                dispatch({ type: 'REORDER_GROUP_MEMBERS', groupId, orderedProjectorIds })
              }
              onUpdateProjector={(patch) => {
                const orig = store.getState().projectors.find((p) => p.id === patch.id);
                if (!orig) return;
                dispatch({ type: 'UPSERT_PROJECTORS', projectors: [{ ...orig, ...patch }] });
              }}
            />
            <div
              role="separator"
              aria-orientation="vertical"
              data-testid="resize-left-handle"
              onMouseDown={(e) => startPanelResize('left', e)}
              className="group relative w-1 shrink-0 cursor-col-resize rounded-full bg-white/[0.04] transition hover:bg-[#FF7849]/60"
            >
              <button
                type="button"
                data-testid="toggle-left-panel"
                onClick={(e) => {
                  e.stopPropagation();
                  updateLayoutPrefs({ leftCollapsed: true });
                }}
                title="Collapse Scene Layers panel"
                aria-label="Collapse Scene Layers panel"
                className="absolute left-0 top-2 z-20 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-r-lg border border-white/[0.08] bg-[#1F222A] px-1 py-1 text-[10px] text-[#A6ABB8] opacity-90 transition hover:bg-[#FF7849] hover:text-[#0C0D10]"
              >
                «
              </button>
            </div>
          </>
        )}

        <main
          id="main-viewport"
          tabIndex={-1}
          className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0C0D10] shadow-[0_12px_36px_rgba(0,0,0,0.45)]"
        >
          {/* Viewport Overlay Toggles */}
          <div className="pointer-events-auto absolute left-3 top-3 z-10 flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#15171C]/90 px-3 py-1 text-[11px] shadow-lg backdrop-blur-md">
            <label className="flex min-h-[24px] cursor-pointer items-center gap-1.5 text-[#F5F6FA]">
              <input
                type="checkbox"
                checked={showTrusses}
                onChange={(e) => setShowTrusses(e.target.checked)}
                className="accent-[#2EE6A6]"
              />
              Trusses
            </label>
            <span className="text-white/15">|</span>
            <label className="flex min-h-[24px] cursor-pointer items-center gap-1.5 text-[#F5F6FA]">
              <input
                type="checkbox"
                checked={showSoffits}
                onChange={(e) => setShowSoffits(e.target.checked)}
                className="accent-[#FF7849]"
              />
              Soffits
            </label>
            <span className="text-white/15">|</span>
            <label className="flex min-h-[24px] cursor-pointer items-center gap-1.5 text-[#F5F6FA]">
              <input
                type="checkbox"
                checked={showBeams}
                onChange={(e) => setShowBeams(e.target.checked)}
                className="accent-[#2EE6A6]"
              />
              Beams
            </label>
            {measureMode && (
              <>
                <span className="text-white/15">|</span>
                <span className="font-medium text-[#2EE6A6]">
                  Click 2 points on 3D Venue to measure
                </span>
              </>
            )}
          </div>

          {/* Missing local assets relink banner (F-04) */}
          {missingAssets.length > 0 && (
            <div
              role="alert"
              className="pointer-events-auto absolute left-3 top-12 z-20 max-w-md rounded-2xl border border-[#FACC15]/45 bg-[#15171C]/95 p-3 text-xs text-[#FEF08A] shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#FACC15]">
                  {missingAssets.length} Aset Lokal Hilang (Perlu Relink)
                </span>
                <button
                  type="button"
                  onClick={() => setMissingAssets([])}
                  className="rounded-lg px-2 py-0.5 text-[10px] text-[#FACC15] hover:bg-white/[0.08]"
                >
                  Tutup
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {missingAssets.map((m) => (
                  <li
                    key={`${m.assetId}-${m.location}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#0C0D10]/70 px-2.5 py-1"
                  >
                    <span className="truncate text-[11px] text-[#F5F6FA]">
                      {m.location}
                      {m.expectedName ? ` (${m.expectedName})` : ''}
                    </span>
                    <label className="shrink-0 cursor-pointer rounded-full bg-[#FACC15] px-2.5 py-0.5 text-[10px] font-semibold text-[#0C0D10] hover:bg-[#fde047]">
                      Relink
                      <input
                        type="file"
                        className="hidden"
                        accept={
                          m.kind === 'model'
                            ? '.fbx,.glb,.gltf,.obj'
                            : 'image/*,video/*'
                        }
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          try {
                            if (m.kind === 'model') {
                              const ok = await handleImport3DModel(f, m.targetId);
                              if (!ok) return;
                            } else if (m.kind === 'floorplan') {
                              const meta = await saveMediaAsset(f);
                              if (meta.kind !== 'image') {
                                flashNotice(
                                  `File "${f.name}" bukan gambar (${meta.kind}). Floor plan membutuhkan file gambar.`,
                                );
                                return;
                              }
                              const curVenue = store.getState().venue;
                              if (curVenue.floorPlan) {
                                dispatch({
                                  type: 'SET_VENUE',
                                  venue: {
                                    ...curVenue,
                                    floorPlan: {
                                      ...curVenue.floorPlan,
                                      fileName: meta.name,
                                      imageUrl: toMediaLibraryRef(meta.id),
                                    },
                                  },
                                });
                              }
                            } else if (m.kind === 'media' && m.targetKind === 'projector' && m.targetId) {
                              const meta = await saveMediaAsset(f);
                              if (meta.kind === 'model') {
                                flashNotice(
                                  `File "${f.name}" adalah model 3D — tidak dapat digunakan sebagai media proyektor.`,
                                );
                                return;
                              }
                              const head = store.getState().projectors.find((p) => p.id === m.targetId);
                              if (head) {
                                dispatch({
                                  type: 'UPSERT_PROJECTORS',
                                  projectors: [
                                    {
                                      ...head,
                                      customMediaUrl: toMediaLibraryRef(meta.id),
                                    },
                                  ],
                                });
                              }
                            } else if (m.kind === 'media' && m.targetId) {
                              const meta = await saveMediaAsset(f);
                              if (meta.kind !== 'model') {
                                dispatch({
                                  type: 'SET_GROUP_MEDIA',
                                  groupId: m.targetId,
                                  mediaMode: 'custom-media',
                                  mediaUrl: toMediaLibraryRef(meta.id),
                                  mediaName: meta.name,
                                  mediaKind: meta.kind,
                                });
                              }
                            }
                            setMissingAssets((prev) =>
                              prev.filter(
                                (x) =>
                                  !(x.assetId === m.assetId && x.location === m.location),
                              ),
                            );
                          } catch (err) {
                            flashNotice(
                              `Gagal relink "${f.name}": ${err instanceof Error ? err.message : String(err)}`,
                            );
                          }
                        }}
                      />
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* WCAG 4.1.3 Status Messages — stable permanently-mounted polite live region */}
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-testid="studio-status-live-region"
            className={
              statusNotice
                ? 'pointer-events-none absolute left-3 top-12 z-30 rounded-full border border-[#2EE6A6]/45 bg-[#15171C]/95 px-3.5 py-1 text-xs font-medium text-[#2EE6A6] shadow-lg backdrop-blur-md'
                : 'sr-only'
            }
          >
            {statusNotice ?? ''}
          </div>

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
            onSelect={(id) => {
              setSelectedId(id);
              if (id) setSelectedLayerId(null);
            }}
            showBeams={showBeams}
            showTrusses={showTrusses}
            showSoffits={showSoffits}
            measureMode={measureMode}
            measurePts={measurePts}
            onMeasurePoint={handleMeasurePoint}
            viewportTool={measureMode ? 'measure' : viewportTool}
            onViewportToolChange={handleViewportToolChange}
            selectedLayerId={selectedLayerId}
            onSelectLayer={setSelectedLayerId}
            onDeleteLayer={handleDeleteVenueLayer}
            onSetLayerRole={(layerId: string, role: LayerRole) =>
              dispatch({ type: 'SET_LAYER_ROLE', layerId, role })
            }
            onToggleLayerVisibility={(layerId: string, visible: boolean) =>
              dispatch({ type: 'TOGGLE_LAYER_VISIBILITY', layerId, visible })
            }
            onToggleLayerTarget={handleToggleLayerTarget}
            onPickSurfaceAction={handlePickSurfaceAction}
            pendingMountPoint={pendingMountPoint}
            placeSpecId={placeSpecId}
            onPlaceSpecIdChange={setPlaceSpecId}
            previewHeads={previewHeads}
            previewPartitions={previewPartitions}
            hoveredPartitionId={hoveredPartitionId}
            onSimulateSelectedLayer={(layerId) => {
              setSelectedLayerId(layerId);
              setFeasibilityOpen(true);
            }}
            walkthroughProgress={walkthroughProgress}
            renderQuality={settings.renderQuality}
            visualMode={visualMode}
            viewportBrightness={viewportBrightness}
            onVisualModeChange={handleVisualModeChange}
            onViewportBrightnessChange={handleViewportBrightnessChange}
            fitCameraTick={fitCameraTick}
            onFitCamera={() => setFitCameraTick((n) => n + 1)}
            gridSnapM={settings.gridSnapM}
            onDrop3DFile={(file) => void handleImport3DModel(file)}
            importBanner={importBanner}
            onUpdateProjector={(head, opts) =>
              dispatch({
                type: 'UPSERT_PROJECTORS',
                source: opts?.source,
                projectors: [head as ProjectorHead],
              })
            }
            onUpdateFixture={(fx) =>
              dispatch({
                type: 'UPSERT_FIXTURES',
                fixtures: [fx as StageFixture],
              })
            }
            gizmoMode={gizmoMode}
            onGizmoModeChange={setGizmoMode}
            onCameraModeChange={(mode) => dispatch({ type: 'SET_CAMERA_MODE', mode })}
            focusSelectedTick={focusSelectedTick}
            onFocusSelected={() => setFocusSelectedTick((n) => n + 1)}
            onUpdateScaleFigure={(figure) =>
              dispatch({ type: 'UPSERT_SCALE_FIGURES', figures: [figure] })
            }
            onSetRackPosition={(position) => dispatch({ type: 'SET_RACK_POSITION', position })}
            onAddScaleFigure={handleAddScaleFigure}
            onCycleProjector={cycleProjector}
            onFocusInspector={focusInspectorPanel}
            onSetDrawnFloors={(rooms) => {
              const before = store.getState().venue.id;
              dispatch({ type: 'SET_DRAWN_FLOORS', rooms });
              const after = store.getState().venue;
              flashNotice(
                after.id === before
                  ? 'Draw Floor rejected — polygon must not self-intersect and must have area > 0'
                  : `Drawn floors updated (${rooms.length}) — Ctrl+Z to undo`,
              );
            }}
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
          projectors={project.projectors}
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
          onAssignProjector={(projectorId, url, name, kind) =>
            dispatch({
              type: 'SET_PROJECTOR_MEDIA',
              projectorId,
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

        <HelpPanelModal
          isOpen={helpModalOpen}
          initialTopicId={helpTopicId}
          onClose={() => setHelpModalOpen(false)}
          onRestartTour={() => {
            setTourOpen(true);
          }}
        />

        <OnboardingTour
          isOpen={tourOpen}
          onComplete={() => {
            localStorage.setItem(ONBOARDING_TOUR_KEY, 'true');
            setTourOpen(false);
          }}
          onSkip={() => {
            localStorage.setItem(ONBOARDING_TOUR_KEY, 'true');
            setTourOpen(false);
          }}
        />

        <AccountSettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          profiles={profiles}
          onSwitchProfile={(id) => {
            const next = switchLocalProfile(id);
            setProfiles(next);
            const active = next.find((p) => p.active);
            flashNotice(`Active local profile: ${active?.displayName ?? id}`);
          }}
          onSaveProfiles={(next) => {
            const saved = saveLocalProfiles(next);
            setProfiles(saved);
            flashNotice('Saved local operator profile');
          }}
          onOpenProjects={() => setProjectsOpen(true)}
          onOpenMediaManager={() => setMediaManagerOpen(true)}
        />

        <ProjectsModal
          open={projectsOpen}
          onClose={() => setProjectsOpen(false)}
          currentProjectId={project.id}
          hasUnsavedChanges={saveStatus === 'unsaved'}
          onSaveAs={openSaveAsDialog}
          onProjectRenamed={(id, newName) => {
            if (id === project.id) {
              dispatch({
                type: 'REPLACE_PROJECT',
                project: { ...store.getState(), name: newName },
              });
              savedRevisionRef.current = store.getState().revision;
            }
          }}
          onOpenProject={(snapshot) => {
            void handleOpenValidatedSnapshot(snapshot, 'Project opened from Projects library');
          }}
          onNewProject={() => {
            const next = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
            next.displayUnit = settings.displayUnit;
            next.ambientLux = settings.projectDefaults.ambientLux;
            next.venue = {
              ...next.venue,
              reflectance: settings.projectDefaults.reflectance,
            };
            next.workspaceMode = settings.workspaceDefault;
            next.humanReferenceVisible = settings.viewportPrefs.humanReferenceVisible;
            dispatch({ type: 'REPLACE_PROJECT', project: next });
            savedRevisionRef.current = store.getState().revision;
            setSaveStatus('saved');
            setMissingAssets([]);
            setSelectedId(null);
            flashNotice('New empty project started with studio defaults');
          }}
          onOpenSample={() => {
            const next = createMagicSplashPreset();
            dispatch({ type: 'REPLACE_PROJECT', project: next });
            savedRevisionRef.current = store.getState().revision;
            setSaveStatus('saved');
            setMissingAssets([]);
            setSelectedId(next.projectors[0]?.id ?? null);
            flashNotice('Magic Splash sample opened (editable, not a preset)');
            void loadMagicSplashSampleFbx(next.id);
          }}
        />

        {saveAsOpen && (
          <div
            role="dialog"
            aria-label="Save As"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={(e) => e.target === e.currentTarget && setSaveAsOpen(false)}
          >
            <form
              className="w-full max-w-sm rounded-2xl border border-white/[0.1] bg-[#15171C] p-4 shadow-2xl"
              onSubmit={async (e) => {
                e.preventDefault();
                const trimmed = saveAsName.trim();
                if (!trimmed) return;
                const newId = `vlx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
                try {
                  const cur = store.getState();
                  await saveSnapshotAs(newId, trimmed, cur);
                  const copyProject: VeldLuxProject = { ...cur, id: newId, name: trimmed };
                  dispatch({ type: 'REPLACE_PROJECT', project: copyProject });
                  savedRevisionRef.current = store.getState().revision;
                  setSaveStatus('saved');
                  setLastSavedAt(Date.now());
                  setSaveAsOpen(false);
                  flashNotice(`Saved as new project "${trimmed}"`);
                } catch (err) {
                  flashNotice(`Save As gagal: ${err instanceof Error ? err.message : String(err)}`);
                }
              }}
            >
              <h3 className="text-sm font-semibold text-[#F5F6FA]">Save As — Salinan Proyek Baru</h3>
              <p className="mt-1 text-[11px] text-[#A6ABB8]">
                Membuat ID proyek baru tanpa mengubah proyek asal.
              </p>
              <input
                type="text"
                value={saveAsName}
                onChange={(e) => setSaveAsName(e.target.value)}
                autoFocus
                aria-label="New project copy name"
                className="mt-3 w-full rounded-xl border border-white/[0.12] bg-[#0C0D10] px-3 py-1.5 text-xs text-[#F5F6FA]"
              />
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSaveAsOpen(false)}
                  className="rounded-xl bg-[#1F222A] px-3 py-1.5 text-xs text-[#A6ABB8] transition hover:text-[#F5F6FA]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#FF7849] px-3 py-1.5 text-xs font-semibold text-[#0C0D10] transition hover:bg-[#ff8a61]"
                >
                  Simpan Salinan
                </button>
              </div>
            </form>
          </div>
        )}

        {layoutPrefs.rightCollapsed ? (
          <div className="flex w-8 shrink-0 flex-col items-center rounded-2xl border border-white/[0.09] bg-[#15171C]/92 py-2 backdrop-blur-md">
            <button
              type="button"
              data-testid="toggle-right-panel"
              onClick={() => updateLayoutPrefs({ rightCollapsed: false })}
              title="Expand Inspector panel"
              aria-label="Expand Inspector panel"
              className="rounded-lg px-1.5 py-2 text-[11px] font-bold text-[#A6ABB8] transition hover:bg-white/[0.08] hover:text-[#FF7849]"
            >
              «
            </button>
          </div>
        ) : (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              data-testid="resize-right-handle"
              onMouseDown={(e) => startPanelResize('right', e)}
              className="group relative w-1 shrink-0 cursor-col-resize rounded-full bg-white/[0.04] transition hover:bg-[#FF7849]/60"
            >
              <button
                type="button"
                data-testid="toggle-right-panel"
                onClick={(e) => {
                  e.stopPropagation();
                  updateLayoutPrefs({ rightCollapsed: true });
                }}
                title="Collapse Inspector panel"
                aria-label="Collapse Inspector panel"
                className="absolute right-0 top-2 z-20 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-l-lg border border-white/[0.08] bg-[#1F222A] px-1 py-1 text-[10px] text-[#A6ABB8] opacity-90 transition hover:bg-[#FF7849] hover:text-[#0C0D10]"
              >
                »
              </button>
            </div>
            <InspectorPanel
              project={project}
              selectedId={selectedId}
              widthPx={layoutPrefs.rightWidthPx}
              onUpdateProjector={(head: ProjectorHead) =>
                dispatch({ type: 'UPSERT_PROJECTORS', projectors: [head] })
              }
              onUpdateGroup={(grp) => dispatch({ type: 'UPSERT_GROUPS', groups: [grp] })}
              onSnapProjectorToTruss={(id) => dispatch({ type: 'SNAP_PROJECTOR_TO_TRUSS', id })}
              onDuplicateProjector={(head) => {
                if (project.workspaceMode === 'simulate') return;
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
                if (project.workspaceMode === 'simulate') return;
                dispatch({ type: 'DELETE_PROJECTOR', id });
                setSelectedId(null);
              }}
              onUpdateFixture={(fx) => dispatch({ type: 'UPSERT_FIXTURES', fixtures: [fx] })}
              onDeleteFixture={(id) => {
                if (project.workspaceMode === 'simulate') return;
                dispatch({ type: 'DELETE_FIXTURE', id });
                setSelectedId(null);
              }}
              onPatchEnvironment={(patch) => dispatch({ type: 'SET_ENVIRONMENT', patch })}
              onSetStageDatum={(stageDatum) => dispatch({ type: 'SET_STAGE_DATUM', stageDatum })}
              onSetInfrastructureMethod={(method, powerControl) =>
                dispatch({ type: 'SET_INFRASTRUCTURE_METHOD', method, powerControl })
              }
              onSetRackPosition={(position) => dispatch({ type: 'SET_RACK_POSITION', position })}
              onSetAvRigLocked={(locked) => dispatch({ type: 'SET_AV_RIG_LOCKED', locked })}
              onUpdateAvRigNode={(nodeId, patch) =>
                dispatch({ type: 'UPDATE_AV_RIG_NODE', nodeId, patch })
              }
              onUpdateAvRigLink={(linkId, patch) =>
                dispatch({ type: 'UPDATE_AV_RIG_LINK', linkId, patch })
              }
              onUpsertLedWalls={(ledWalls) => dispatch({ type: 'UPSERT_LED_WALLS', ledWalls })}
              onDeleteLedWall={(id) => dispatch({ type: 'DELETE_LED_WALL', id })}
              onSetProjectorMedia={(projectorId, mediaMode, mediaUrl, mediaName, fitMode, mediaKind) =>
                dispatch({
                  type: 'SET_PROJECTOR_MEDIA',
                  projectorId,
                  mediaMode,
                  mediaUrl,
                  mediaName,
                  fitMode,
                  mediaKind,
                })
              }
              onUngroupProjectors={(projectorIds) => dispatch({ type: 'UNGROUP_PROJECTORS', projectorIds })}
              onOpenMediaManager={() => setMediaManagerOpen(true)}
              onUpdateScaleFigure={(figure) =>
                dispatch({ type: 'UPSERT_SCALE_FIGURES', figures: [figure] })
              }
              onDeleteScaleFigure={(id) => {
                if (project.workspaceMode === 'simulate') return;
                dispatch({ type: 'DELETE_SCALE_FIGURE', id });
                if (selectedId === id) setSelectedId(null);
              }}
              onAddScaleFigure={handleAddScaleFigure}
              onSelectObject={(id) => {
                setSelectedId(id);
                if (id) setSelectedLayerId(null);
              }}
              onCameraMode={(mode) => dispatch({ type: 'SET_CAMERA_MODE', mode })}
              onUpsertControlDevices={(devices: ControlPowerDevice[]) => dispatch({ type: 'UPSERT_CONTROL_DEVICES', devices })}
              onDeleteControlDevices={(ids: string[]) => {
                if (project.workspaceMode === 'simulate') return;
                dispatch({ type: 'DELETE_CONTROL_DEVICES', ids });
                if (selectedId && ids.includes(selectedId)) setSelectedId(null);
              }}
              onConnectCables={(cables: ProductionCable[]) => dispatch({ type: 'CONNECT_CABLES', cables })}
              onDisconnectCables={(ids: string[]) => dispatch({ type: 'DISCONNECT_CABLES', ids })}
              onAutoPatchDmx={(fixtureIds?: string[]) => dispatch({ type: 'AUTO_PATCH_DMX', fixtureIds })}
              onAutoChainDmx={(sourceId: string, port: string, fixtureIds: string[]) =>
                dispatch({ type: 'AUTO_CHAIN_DMX', sourceId, port, fixtureIds })
              }
              gridSnapM={settings.gridSnapM}
            />
          </>
        )}
      </div>

      {!layoutPrefs.dockCollapsed && (
        <div
          role="separator"
          aria-orientation="horizontal"
          data-testid="resize-dock-handle"
          onMouseDown={(e) => startPanelResize('dock', e)}
          className="h-1 shrink-0 cursor-row-resize rounded-full bg-white/[0.04] transition hover:bg-[#FF7849]/60"
        />
      )}

      <PlayDock
        project={project}
        qc={qc}
        selectedId={selectedId}
        expanded={dockExpanded}
        onToggleExpand={() => setDockExpanded((e) => !e)}
        heightPx={layoutPrefs.dockHeightPx}
        collapsed={layoutPrefs.dockCollapsed}
        onToggleCollapse={() => updateLayoutPrefs({ dockCollapsed: !layoutPrefs.dockCollapsed })}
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
        onSetProjectorMedia={(projectorId, mediaMode, mediaUrl, mediaName, fitMode, mediaKind) =>
          dispatch({
            type: 'SET_PROJECTOR_MEDIA',
            projectorId,
            mediaMode,
            mediaUrl,
            mediaName,
            fitMode,
            mediaKind,
          })
        }
        onUpdateProjector={(head) => dispatch({ type: 'UPSERT_PROJECTORS', projectors: [head] })}
        onSnapProjectorToTruss={(id) => dispatch({ type: 'SNAP_PROJECTOR_TO_TRUSS', id })}
        onOpenAddProjector={() => setAddProjectorOpen(true)}
        onOpenPlacementTool={() => setPlacementModalOpen(true)}
        onOpenFeasibilityPlanner={() => setFeasibilityOpen(true)}
        onOpenFloorPlanStudio={() => setFloorPlanModalOpen(true)}
        onOpenMediaManager={() => setMediaManagerOpen(true)}
        onOpenLensView={(head) => setLensViewHeadId(head.id)}
        onImport3DFile={(file) => void handleImport3DModel(file)}
        onFitCamera={() => setFitCameraTick((n) => n + 1)}
        onFocusSelected={() => setFocusSelectedTick((n) => n + 1)}
        onCameraMode={(mode) => dispatch({ type: 'SET_CAMERA_MODE', mode })}
        onPatchEnvironment={(patch) => dispatch({ type: 'SET_ENVIRONMENT', patch })}
        onEnable1to1={() => dispatch({ type: 'ENABLE_CALIBRATION_1TO1' })}
        onViewportToolChange={handleViewportToolChange}
        measureMode={measureMode}
        measurePts={measurePts}
        onRescaleVenueByReference={(realDistanceM, measuredDistanceM, note) => {
          const factor = realDistanceM / Math.max(1e-4, measuredDistanceM);
          dispatch({ type: 'RESIZE_VENUE_PHYSICAL', factor, mode: 'scale-with-devices' });
          dispatch({
            type: 'VERIFY_VENUE_SCALE',
            verified: true,
            reference: `${note || '2-Pt Reference'} (${realDistanceM.toFixed(2)} m)`,
          });
          void syncRef.current?.uploadVenueMesh(store.getState().venue.id);
          setMeasureMode(false);
          setViewportTool('select');
          setFitCameraTick((n) => n + 1);
          flashNotice(
            `Rescaled venue 1:1 (${factor.toFixed(4)}×: ${measuredDistanceM.toFixed(2)} m → ${realDistanceM.toFixed(2)} m)`,
          );
        }}
        onVerifyVenueScale={(verified, reference) => {
          dispatch({ type: 'VERIFY_VENUE_SCALE', verified, reference });
          flashNotice(`Venue scale verified (${reference ?? '1:1'})`);
        }}
        onAddScaleFigure={handleAddScaleFigure}
        onCreateGroupFromSelection={(name, ids, orientation = 'custom', color = '#22d3ee') =>
          dispatch({
            type: 'CREATE_GROUP_FROM_SELECTION',
            groupId: `grp-${Date.now().toString(36).slice(-4)}`,
            name,
            orientation,
            color,
            projectorIds: ids,
            blendEnabled: false,
          })
        }
        onAddGroupMembers={(groupId, projectorIds) =>
          dispatch({ type: 'ADD_GROUP_MEMBERS', groupId, projectorIds })
        }
        onRemoveGroupMembers={(groupId, projectorIds) =>
          dispatch({ type: 'REMOVE_GROUP_MEMBERS', groupId, projectorIds })
        }
        onReorderGroupMembers={(groupId, orderedProjectorIds) =>
          dispatch({ type: 'REORDER_GROUP_MEMBERS', groupId, orderedProjectorIds })
        }
        onUngroupProjectors={(projectorIds) => dispatch({ type: 'UNGROUP_PROJECTORS', projectorIds })}
        onDeleteGroup={(groupId) => dispatch({ type: 'DELETE_GROUP', groupId })}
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
        onCaptureCue={(name, fadeSec) => {
          const id = `cue-${Date.now().toString(36)}`;
          dispatch({
            type: 'UPSERT_CUE',
            cue: {
              id,
              name,
              fadeSec,
              ambientLux: project.ambientLux,
              fogDensity: project.fogDensity ?? 0,
              layoutBrightness: project.layoutBrightness,
              walkthroughProgress,
              fixtureStates: Object.fromEntries(
                project.fixtures.map((fx) => [
                  fx.id,
                  { power: fx.power, intensity: fx.intensity, colorHex: fx.colorHex },
                ]),
              ),
              projectorStates: Object.fromEntries(
                project.projectors.map((pj) => [
                  pj.id,
                  { power: pj.power, pattern: pj.patternOverlay },
                ]),
              ),
            },
          });
          flashNotice(`Captured show cue "${name}"`);
        }}
        onTriggerCue={(id) => {
          dispatch({ type: 'TRIGGER_CUE', id });
          const cue = (project.cues ?? []).find((c) => c.id === id);
          if (cue?.walkthroughProgress !== undefined) {
            setWalkthroughProgress(cue.walkthroughProgress);
          }
          if (cue) flashNotice(`Triggered cue "${cue.name}" (${cue.fadeSec}s)`);
        }}
        onDeleteCue={(id) => dispatch({ type: 'DELETE_CUE', id })}
      />

      {/* Modals */}
      {lensViewHead && (
        <LensViewModal
          head={lensViewHead}
          project={project}
          onClose={() => setLensViewHeadId(null)}
        />
      )}

      {calibrateOpen && (
        <CalibrateModelPanel
          venue={project.venue}
          measurePts={measurePts}
          measuring={measureMode}
          disabled={project.workspaceMode === 'simulate'}
          onStartPickTwoPoints={() => {
            setMeasurePts({ p1: null, p2: null });
            setMeasureMode(true);
            setViewportTool('measure');
            setPendingMountPoint(null);
          }}
          onApply={(calibration, summary) => {
            const before = store.getState().venue.id;
            dispatch({ type: 'CALIBRATE_VENUE_MODEL', calibration });
            if (store.getState().venue.id === before) {
              flashNotice('Calibration unchanged (same scale/axis or invalid input)');
              return;
            }
            setMeasureMode(false);
            setMeasurePts({ p1: null, p2: null });
            setViewportTool('select');
            setFitCameraTick((n) => n + 1);
            flashNotice(`Calibrated venue — ${summary} (Ctrl+Z to undo)`);
          }}
          onClose={() => setCalibrateOpen(false)}
        />
      )}

      {floorPlanModalOpen && (
        <FloorPlanStudioModal
          initialPlan={project.venue.floorPlan}
          initialDxfText={floorPlanDxfPrefill?.dxfText}
          initialVenueName={floorPlanDxfPrefill?.venueName}
          getAuthHeaders={() => syncRef.current?.getAuthHeaders() ?? {}}
          onExtrude={(spec: FloorPlanSpec, venueName: string) => {
            dispatch({ type: 'EXTRUDE_FLOOR_PLAN', spec, venueName });
            void syncRef.current?.uploadVenueMesh(store.getState().venue.id);
            setFitCameraTick((n) => n + 1);
            flashNotice(`Extruded 2D Floor Plan into 3D Venue "${venueName}"`);
          }}
          onClose={() => {
            setFloorPlanModalOpen(false);
            setFloorPlanDxfPrefill(null);
          }}
        />
      )}

      {placementModalOpen && (
        <PlacementToolModal
          project={project}
          onApplyHeads={(heads) => {
            const validGroupIds = new Set(store.getState().groups.map((g) => g.id));
            const groupedCount = heads.filter((h) => Boolean(h.groupId && validGroupIds.has(h.groupId))).length;
            dispatch({ type: 'ADD_PROJECTOR', projectors: heads });
            if (heads[0]?.id) setSelectedId(heads[0].id);
            if (groupedCount === 0) {
              flashNotice(`Added ${heads.length} independent calibrated Projector Heads`);
            } else if (groupedCount === heads.length) {
              flashNotice(`Added ${heads.length} grouped calibrated Projector Heads`);
            } else {
              flashNotice(
                `Added ${heads.length} calibrated Projector Heads (${groupedCount} grouped, ${heads.length - groupedCount} independent)`,
              );
            }
          }}
          onClose={() => setPlacementModalOpen(false)}
        />
      )}

      <AddProjectorPopover
        open={addProjectorOpen}
        initialSpecId={addProjectorSpecId}
        onClose={() => {
          setAddProjectorOpen(false);
          setAddProjectorSpecId(undefined);
        }}
        venue={project.venue}
        targetPartitions={project.targetPartitions}
        recentSpecs={settings.recentProjectorSpecs}
        gridSnapM={settings.gridSnapM}
        disabled={project.workspaceMode === 'simulate'}
        onAddProjectors={(heads, usedSpecId) => {
          dispatch({ type: 'ADD_PROJECTOR', projectors: heads });
          if (heads[0]?.id) setSelectedId(heads[0].id);
          setSettings((prev) => {
            const nextRecent = [
              usedSpecId,
              ...prev.recentProjectorSpecs.filter((id) => id !== usedSpecId),
            ].slice(0, 6);
            const next: VeldLuxSettings = { ...prev, recentProjectorSpecs: nextRecent };
            saveLocalSettings(next);
            return next;
          });
          flashNotice(`Added ${heads.length} independent projector${heads.length > 1 ? 's' : ''}`);
        }}
      />

      {qcModalOpen && (
        <QcAuditModal
          qc={qc}
          onSelectHead={setSelectedId}
          onClose={() => setQcModalOpen(false)}
        />
      )}

      {mcpModalOpen && (
        <McpStatusModal
          mcpConnected={mcpConnected}
          sessionInfo={mcpSession}
          onRotateToken={async () => (await syncRef.current?.rotateToken()) ?? null}
          onCreateNewSession={async () =>
            (await syncRef.current?.createNewSession(store.getState())) ?? null
          }
          onClose={() => setMcpModalOpen(false)}
        />
      )}

      <FeasibilityPlannerModal
        open={feasibilityOpen}
        project={project}
        selectedLayerId={selectedLayerId}
        onPreviewHeadsChange={setPreviewHeads}
        onPreviewPartitionsChange={setPreviewPartitions}
        onHoverPartition={setHoveredPartitionId}
        onClose={() => {
          setFeasibilityOpen(false);
          setPreviewHeads([]);
          setPreviewPartitions([]);
          setHoveredPartitionId(null);
        }}
        onSavePartitions={(partitions) =>
          dispatch({ type: 'SET_TARGET_PARTITIONS', partitions })
        }
        onSetLayerMaterial={(layerId, material) =>
          dispatch({ type: 'SET_LAYER_MATERIAL', layerId, material })
        }
        onApplyEnvironment={(patch, switchToSim) => {
          dispatch({ type: 'SET_ENVIRONMENT', patch });
          if (switchToSim) handleVisualModeChange('simulation');
          flashNotice(
            `Lingkungan & atmosfer diperbarui (${patch.ambientLux ?? project.ambientLux} lx, fog ${Math.round((patch.fogDensity ?? project.fogDensity ?? 0) * 100)}%)`,
          );
        }}
        onSetVisualMode={handleVisualModeChange}
        onApplyProjectors={(heads, groups, summaryText) => {
          dispatch({
            type: 'APPLY_PARTITION_PLAN',
            heads,
            groups,
            replaceExistingPlanHeads: true,
          });
          if (heads[0]?.id) setSelectedId(heads[0].id);
          flashNotice(summaryText);
        }}
      />
    </div>
  );
};
