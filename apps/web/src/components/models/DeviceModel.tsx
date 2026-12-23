import React, { useMemo } from 'react';
import {
  resolveFixtureBodyDimensions,
  type DeviceModelFamily,
  type StageFixture,
} from '@veldlux/core';
import { ParModel } from './ParModel';
import { MovingHeadModel } from './MovingHeadModel';
import { FloodWashModel } from './FloodWashModel';
import { FogMachineModel } from './FogMachineModel';
import { SpeakerModel } from './SpeakerModel';
import { LedPanelModel } from './LedWallModel';
import {
  DimmerPackModel,
  DmxNodeModel,
  DmxSplitterModel,
  GenericBoxModel,
  LightingConsoleModel,
  PowerDistroModel,
} from './ControlPowerModels';
import type { FixtureModelProps } from './shared';

/**
 * Family → component. Kind → family lives in `@veldlux/core` (`resolveDeviceModelFamily`),
 * so a new `FixtureKind` only needs a line there; unknown kinds render `GenericBoxModel`.
 */
export const FIXTURE_MODEL_COMPONENTS: Partial<Record<DeviceModelFamily, React.ComponentType<FixtureModelProps>>> = {
  'led-par': ParModel,
  'moving-head': MovingHeadModel,
  'flood-wash': FloodWashModel,
  'fog-machine': FogMachineModel,
  speaker: SpeakerModel,
  subwoofer: SpeakerModel,
  'wall-speaker': SpeakerModel,
  'led-panel': LedPanelModel,
  'lighting-console': LightingConsoleModel,
  'dmx-node': DmxNodeModel,
  'dmx-splitter': DmxSplitterModel,
  'dimmer-pack': DimmerPackModel,
  'power-distro': PowerDistroModel,
};

/** Procedural real-size model for any stage fixture (lighting, atmosphere, audio, control & power). */
export function DeviceModel({
  fixture,
  selected,
  onSelect,
}: {
  fixture: StageFixture;
  selected: boolean;
  onSelect: () => void;
}) {
  const dims = useMemo(
    () => resolveFixtureBodyDimensions(fixture),
    [fixture.kind, fixture.specId, fixture.panelSize?.widthM, fixture.panelSize?.heightM],
  );
  const Component = FIXTURE_MODEL_COMPONENTS[dims.family] ?? GenericBoxModel;
  return <Component fixture={fixture} dims={dims} selected={selected} onSelect={onSelect} />;
}
