import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createMagicSplashPreset,
  importFlxJson,
  ProjectStore,
  type ProjectCommand,
  type VeldLuxProject,
} from '@veldlux/core';
import { InspectorPanel } from './components/InspectorPanel';
import { LayersPanel } from './components/LayersPanel';
import { PlayDock } from './components/PlayDock';
import { TopBar } from './components/TopBar';
import { Viewport3D } from './components/Viewport3D';
import { connectLiveSync, type LiveSyncClient } from './lib/liveSync';

export const App: React.FC = () => {
  const storeRef = useRef<ProjectStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new ProjectStore(createMagicSplashPreset());
  }
  const store = storeRef.current;

  const [project, setProject] = useState<VeldLuxProject>(() => store.getState());
  const [selectedId, setSelectedId] = useState<string | null>('pj-lantai-8');
  const [mcpConnected, setMcpConnected] = useState(false);
  const [showBeams, setShowBeams] = useState(false);
  const [showTrusses, setShowTrusses] = useState(true);
  const [showSoffits, setShowSoffits] = useState(true);
  const [walkthroughProgress, setWalkthroughProgress] = useState(0);
  const syncRef = useRef<LiveSyncClient | null>(null);

  useEffect(() => {
    const unsub = store.subscribe((next) => setProject(next));
    const client = connectLiveSync(
      (remoteState) => store.dispatch({ type: 'REPLACE_PROJECT', project: remoteState }),
      setMcpConnected,
    );
    syncRef.current = client;
    return () => {
      unsub();
      client.close();
    };
  }, [store]);

  const dispatch = (cmd: ProjectCommand) => {
    store.dispatch(cmd);
    syncRef.current?.sendCommand(cmd);
  };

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

  const handleImportFlx = async (file: File) => {
    const txt = await file.text();
    const raw = JSON.parse(txt) as Record<string, unknown>;
    if (raw.version === '2.0' && raw.venue && raw.projectors) {
      dispatch({ type: 'REPLACE_PROJECT', project: raw as unknown as VeldLuxProject });
    } else {
      const converted = importFlxJson(raw, project.venue);
      dispatch({ type: 'REPLACE_PROJECT', project: converted });
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0e14] text-slate-100">
      <TopBar
        project={project}
        qc={qc}
        mcpConnected={mcpConnected}
        canUndo={store.canUndo()}
        canRedo={store.canRedo()}
        onUndo={() => store.undo()}
        onRedo={() => store.redo()}
        onCameraMode={(mode) => dispatch({ type: 'SET_CAMERA_MODE', mode })}
        onDisplayUnit={(unit) => dispatch({ type: 'SET_DISPLAY_UNIT', unit })}
        onImportFlx={handleImportFlx}
        onExportTechRider={() =>
          downloadText(`${project.id}-tech-rider.md`, store.exportTechRiderMarkdown(), 'text/markdown')
        }
        onExportJson={() =>
          downloadText(`${project.id}.veldlux.json`, JSON.stringify(project, null, 2), 'application/json')
        }
        onEnable1to1={() => {
          dispatch({ type: 'DETECT_ALL_SURFACES' });
          for (const g of project.groups) {
            dispatch({ type: 'SET_GROUP_MEDIA', groupId: g.id, mediaMode: 'calibration-1to1', fitMode: 'stretch' });
          }
        }}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <LayersPanel
          project={project}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onToggleLayer={(layerId, visible) =>
            dispatch({ type: 'TOGGLE_LAYER_VISIBILITY', layerId, visible })
          }
        />

        <main className="relative flex min-w-0 flex-1 flex-col">
          {/* Viewport Overlay Toggles */}
          <div className="pointer-events-auto absolute left-3 top-3 z-10 flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#0d121b]/90 px-2 py-1 text-[11px] backdrop-blur">
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={showTrusses}
                onChange={(e) => setShowTrusses(e.target.checked)}
                className="accent-cyan-400"
              />
              Trusses
            </label>
            <span className="text-slate-700">|</span>
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={showSoffits}
                onChange={(e) => setShowSoffits(e.target.checked)}
                className="accent-amber-400"
              />
              Soffits
            </label>
            <span className="text-slate-700">|</span>
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={showBeams}
                onChange={(e) => setShowBeams(e.target.checked)}
                className="accent-cyan-400"
              />
              Beams
            </label>
          </div>

          <Viewport3D
            project={project}
            selectedId={selectedId}
            onSelect={setSelectedId}
            showBeams={showBeams}
            showTrusses={showTrusses}
            showSoffits={showSoffits}
            walkthroughProgress={walkthroughProgress}
          />
        </main>

        <InspectorPanel
          project={project}
          selectedId={selectedId}
          onUpdateProjector={(head) => dispatch({ type: 'UPSERT_PROJECTORS', projectors: [head] })}
          onDeleteProjector={(id) => {
            dispatch({ type: 'DELETE_PROJECTOR', id });
            setSelectedId(null);
          }}
          onUpdateFixture={(fx) => dispatch({ type: 'UPSERT_FIXTURES', fixtures: [fx] })}
          onDeleteFixture={(id) => {
            dispatch({ type: 'DELETE_FIXTURE', id });
            setSelectedId(null);
          }}
        />
      </div>

      <PlayDock
        project={project}
        qc={qc}
        onStep={(step) => {
          dispatch({ type: 'SET_PLAY_STEP', step });
          if (step === 'show') dispatch({ type: 'SET_CAMERA_MODE', mode: 'walkthrough' });
        }}
        onDetectSurfaces={() => dispatch({ type: 'DETECT_ALL_SURFACES' })}
        onGroupBlend={(groupId, enabled, curve) =>
          dispatch({ type: 'SET_GROUP_BLEND', groupId, enabled, curve })
        }
        onGroupMediaMode={(groupId, mediaMode) =>
          dispatch({ type: 'SET_GROUP_MEDIA', groupId, mediaMode, fitMode: 'stretch' })
        }
        walkthroughProgress={walkthroughProgress}
        onWalkthroughProgress={(v) => {
          setWalkthroughProgress(v);
          if (project.cameraMode !== 'walkthrough') {
            dispatch({ type: 'SET_CAMERA_MODE', mode: 'walkthrough' });
          }
        }}
      />
    </div>
  );
};
