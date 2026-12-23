/**
 * Tiny external store shared by the in-canvas Draw Floor layer and the DOM HUD.
 * Pure geometry/state transitions live in `@veldlux/core` (`drawFloorReducer`, `snapFloorPoint`).
 */
import { useSyncExternalStore } from 'react';
import {
  drawFloorReducer,
  INITIAL_DRAW_FLOOR_SESSION,
  type DrawFloorAction,
  type DrawFloorSession,
  type FloorSnapResult,
} from '@veldlux/core';

export interface DrawFloorUiState {
  session: DrawFloorSession;
  cursor: FloorSnapResult | null;
}

let state: DrawFloorUiState = { session: INITIAL_DRAW_FLOOR_SESSION, cursor: null };
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function getDrawFloorState(): DrawFloorUiState {
  return state;
}

export function dispatchDrawFloor(action: DrawFloorAction): void {
  const next = drawFloorReducer(state.session, action);
  if (next === state.session) return;
  state = { ...state, session: next };
  emit();
}

export function setDrawFloorCursor(cursor: FloorSnapResult | null): void {
  if (cursor === state.cursor) return;
  state = { ...state, cursor };
  emit();
}

export function resetDrawFloor(): void {
  state = { session: INITIAL_DRAW_FLOOR_SESSION, cursor: null };
  emit();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useDrawFloorState(): DrawFloorUiState {
  return useSyncExternalStore(subscribe, getDrawFloorState, getDrawFloorState);
}
