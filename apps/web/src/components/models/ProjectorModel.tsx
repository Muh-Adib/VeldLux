import React, { useMemo } from 'react';
import * as THREE from 'three';
import { resolveProjectorModelGeometry } from '@veldlux/core';
import {
  FINISH,
  basicMat,
  boxGeo,
  circleGeo,
  cylGeo,
  housingMat,
  mergedBoxes,
  noRaycast,
  stdMat,
  torusGeo,
  type PartBox,
} from './shared';

/**
 * Projector chassis in projector-local space (optical axis −Z, +Y up, +X right), centered on the
 * pivot. Size = catalog datasheet `dimensionsMm` [W, D, H] (fallback: estimated class size).
 * Parent group applies the YXZ projector quaternion.
 */
export function ProjectorModel({
  specId,
  selected,
  powered,
  statusColor,
  mountOrientation,
}: {
  specId: string;
  selected: boolean;
  powered: boolean;
  statusColor: string;
  mountOrientation?: 'ceiling-inverted' | 'tabletop';
}) {
  const g = useMemo(() => resolveProjectorModelGeometry(specId), [specId]);
  const { wM: w, hM: h, dM: d } = g;
  const key = `${w}:${h}:${d}`;

  // Side intake/exhaust vents: horizontal slats on both side faces.
  const vents = useMemo(() => {
    const slats: PartBox[] = [];
    const n = Math.max(4, Math.min(10, Math.round(h / 0.018)));
    const slatH = (h * 0.55) / n / 1.8;
    for (let i = 0; i < n; i++) {
      const y = -h * 0.27 + (i + 0.5) * ((h * 0.55) / n);
      for (const side of [-1, 1]) slats.push([0.004, slatH, d * 0.42, side * (w / 2 + 0.001), y, d * 0.12]);
    }
    return mergedBoxes(`pj-vents:${key}`, slats);
  }, [key, w, h, d]);

  // Front intake grille beside the lens (opposite side of an offset lens).
  const frontGrille = useMemo(() => {
    const slats: PartBox[] = [];
    const gx = g.lensOffsetXM === 0 ? w * 0.34 : w * 0.24;
    const n = 6;
    for (let i = 0; i < n; i++) {
      slats.push([w * 0.22, h * 0.035, 0.003, gx, -h * 0.25 + i * h * 0.1, -d / 2 - 0.001]);
    }
    return mergedBoxes(`pj-fgrille:${key}:${g.lensOffsetXM}`, slats);
  }, [key, g.lensOffsetXM, w, h, d]);

  const feet = useMemo(() => {
    const fx = w / 2 - 0.035;
    const fz = d / 2 - 0.04;
    return mergedBoxes(`pj-feet:${key}`, [
      [0.03, 0.012, 0.03, -fx, -h / 2 - 0.006, -fz],
      [0.03, 0.012, 0.03, fx, -h / 2 - 0.006, -fz],
      [0.03, 0.012, 0.03, -fx, -h / 2 - 0.006, fz],
      [0.03, 0.012, 0.03, fx, -h / 2 - 0.006, fz],
    ]);
  }, [key, w, h, d]);

  const lensR = g.lensRadiusM;
  const barrelLen = g.largeVenue ? Math.max(0.06, d * 0.2) : Math.max(0.025, d * 0.07);
  const glassColor = powered ? statusColor : '#334155';
  const lensX = g.lensOffsetXM;
  const lensY = g.lensOffsetYM;

  return (
    <group>
      {/* Main housing (rounded look via a slightly inset top shell) */}
      <mesh geometry={boxGeo(w, h * 0.92, d)} material={housingMat(selected)} />
      <mesh
        position={[0, h * 0.46 - 0.002, 0]}
        geometry={boxGeo(w * 0.97, h * 0.08, d * 0.97)}
        material={housingMat(selected, FINISH.bodyLight)}
      />
      <mesh raycast={noRaycast} geometry={vents} material={stdMat({ color: FINISH.rubber, roughness: 0.9 })} />
      <mesh raycast={noRaycast} geometry={frontGrille} material={stdMat({ color: FINISH.rubber, roughness: 0.9 })} />
      {mountOrientation !== 'ceiling-inverted' && (
        <mesh raycast={noRaycast} geometry={feet} material={stdMat({ color: FINISH.rubber, roughness: 0.95 })} />
      )}

      {g.ultraShortThrow ? (
        /* UST: mirror window on the top-front edge */
        <mesh
          raycast={noRaycast}
          position={[0, h * 0.5 + 0.001, -d * 0.28]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={boxGeo(w * 0.42, d * 0.28, 0.004)}
          material={stdMat({ color: glassColor, metalness: 0.2, roughness: 0.1, emissive: glassColor, emissiveIntensity: powered ? 0.6 : 0 })}
        />
      ) : (
        <group position={[lensX, lensY, -d / 2]}>
          {/* Bezel ring + barrel + glass element (barrel along −Z) */}
          <mesh raycast={noRaycast} position={[0, 0, -0.002]} geometry={torusGeo(lensR * 1.12, lensR * 0.12)} material={stdMat({ color: FINISH.metal, metalness: 0.8, roughness: 0.3 })} />
          <mesh
            raycast={noRaycast}
            rotation={[Math.PI / 2, 0, 0]}
            position={[0, 0, -barrelLen / 2]}
            geometry={cylGeo(lensR, lensR * 1.08, barrelLen, 24)}
            material={stdMat({ color: FINISH.rubber, metalness: 0.6, roughness: 0.35 })}
          />
          {g.largeVenue && (
            <mesh
              raycast={noRaycast}
              rotation={[Math.PI / 2, 0, 0]}
              position={[0, 0, -barrelLen * 0.55]}
              geometry={cylGeo(lensR * 1.04, lensR * 1.04, barrelLen * 0.18, 24)}
              material={stdMat({ color: FINISH.metal, metalness: 0.7, roughness: 0.4 })}
            />
          )}
          <mesh
            raycast={noRaycast}
            position={[0, 0, -barrelLen - 0.001]}
            rotation={[0, Math.PI, 0]}
            geometry={circleGeo(lensR * 0.82, 24)}
            material={basicMat(glassColor, 1, THREE.DoubleSide)}
          />
        </group>
      )}

      {/* Status LED + rear I/O panel */}
      <mesh raycast={noRaycast} position={[w * 0.38, h * 0.5 + 0.004, d * 0.3]} geometry={boxGeo(0.02, 0.006, 0.008)} material={basicMat(statusColor)} />
      <mesh raycast={noRaycast} position={[0, -h * 0.05, d / 2 + 0.001]} geometry={boxGeo(w * 0.7, h * 0.45, 0.003)} material={stdMat({ color: FINISH.grill, roughness: 0.8 })} />

      {g.largeVenue && (
        <>
          {/* Carry handles on top (front + rear) + rigging frame posts */}
          {[-1, 1].map((s) => (
            <mesh
              key={`h${s}`}
              raycast={noRaycast}
              position={[0, h / 2, s * d * 0.36]}
              geometry={torusGeo(Math.min(w * 0.22, 0.12), 0.008, Math.PI)}
              material={stdMat({ color: FINISH.alloy, metalness: 0.8, roughness: 0.3 })}
            />
          ))}
          {[-1, 1].flatMap((sx) =>
            [-1, 1].map((sz) => (
              <mesh
                key={`p${sx}${sz}`}
                raycast={noRaycast}
                position={[sx * (w / 2 + 0.012), 0, sz * (d / 2 - 0.03)]}
                geometry={boxGeo(0.02, h * 1.04, 0.02)}
                material={stdMat({ color: FINISH.metal, metalness: 0.7, roughness: 0.4 })}
              />
            )),
          )}
        </>
      )}

      {mountOrientation === 'ceiling-inverted' && (
        /* Ceiling bracket: plate on the chassis top + short drop pipe (chassis-local up). */
        <group position={[0, h / 2, 0]}>
          <mesh raycast={noRaycast} position={[0, 0.006, 0]} geometry={boxGeo(w * 0.55, 0.012, d * 0.55)} material={stdMat({ color: FINISH.metal, metalness: 0.7 })} />
          <mesh raycast={noRaycast} position={[0, 0.03, 0]} geometry={boxGeo(0.12, 0.04, 0.12)} material={stdMat({ color: FINISH.metal, metalness: 0.7 })} />
          <mesh raycast={noRaycast} position={[0, 0.22, 0]} geometry={cylGeo(0.022, 0.022, 0.34, 12)} material={stdMat({ color: FINISH.alloy, metalness: 0.8, roughness: 0.3 })} />
        </group>
      )}
    </group>
  );
}
