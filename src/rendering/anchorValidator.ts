import type { PropPlacement } from '../game/cityLayout';

export type AnchorDetailKind =
  | 'sign'
  | 'awning'
  | 'balcony'
  | 'pipe'
  | 'ac_unit'
  | 'lamp'
  | 'fire_escape'
  | 'banner'
  | 'window_trim'
  | 'cornice'
  | 'parapet'
  | 'curb'
  | 'stair_tread'
  | 'flower_box'
  | 'ivy'
  | 'prop';

export interface WallAnchorSpec {
  buildingId: string;
  wallCenter: [number, number, number];
  normal: [number, number, number];
  maxLateralSpan: number;
  baseY: number;
  topY: number;
}

export interface AnchorDetailRecord {
  id: string;
  kind: AnchorDetailKind;
  anchorType: 'wall' | 'roof' | 'ground';
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
  normal?: [number, number, number];
  expectedNormal?: [number, number, number];
  wallAnchor?: WallAnchorSpec;
  groundY?: number;
  roofTopY?: number;
  roofBoundsMin?: [number, number];
  roofBoundsMax?: [number, number];
  allowBelowGround?: boolean;
}

export interface AnchorValidationViolation {
  id: string;
  kind: AnchorDetailKind;
  reason: 'floating' | 'misoriented' | 'depth_overflow' | 'coplanar' | 'sliver' | 'ground_pivot';
  detail: string;
}

export interface AnchorValidationReport {
  passed: boolean;
  totalChecked: number;
  floatingCount: number;
  misorientedCount: number;
  depthOverflowCount: number;
  coplanarCount: number;
  sliverCount: number;
  groundPivotCount: number;
  violations: AnchorValidationViolation[];
}

export class AnchorValidationTracker {
  private records: AnchorDetailRecord[] = [];
  private wallFaceBoxes: Map<string, Array<{ minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number; id: string }>> = new Map();

  public record(rec: AnchorDetailRecord): void {
    this.records.push(rec);
    if (rec.anchorType === 'wall' && rec.wallAnchor) {
      const key = `${rec.wallAnchor.buildingId}_${rec.wallAnchor.normal.join(',')}`;
      const arr = this.wallFaceBoxes.get(key) ?? [];
      arr.push({
        id: rec.id,
        minX: rec.boundsMin[0],
        minY: rec.boundsMin[1],
        minZ: rec.boundsMin[2],
        maxX: rec.boundsMax[0],
        maxY: rec.boundsMax[1],
        maxZ: rec.boundsMax[2],
      });
      this.wallFaceBoxes.set(key, arr);
    }
  }

  public recordGroundProp(p: PropPlacement, halfW: number, height: number, halfD: number): void {
    this.record({
      id: p.id,
      kind: 'prop',
      anchorType: 'ground',
      boundsMin: [p.x - halfW, p.y, p.z - halfD],
      boundsMax: [p.x + halfW, p.y + height, p.z + halfD],
      groundY: p.y,
    });
  }

  public validate(): AnchorValidationReport {
    const violations: AnchorValidationViolation[] = [];
    let floatingCount = 0;
    let misorientedCount = 0;
    let depthOverflowCount = 0;
    let coplanarCount = 0;
    let sliverCount = 0;
    let groundPivotCount = 0;

    for (const r of this.records) {
      const dx = r.boundsMax[0] - r.boundsMin[0];
      const dy = r.boundsMax[1] - r.boundsMin[1];
      const dz = r.boundsMax[2] - r.boundsMin[2];
      const minDim = Math.min(dx, dy, dz);

      if (minDim < 0.02) {
        sliverCount++;
        violations.push({
          id: r.id,
          kind: r.kind,
          reason: 'sliver',
          detail: `minDim=${minDim.toFixed(4)}m < 0.02m`,
        });
      }

      if (r.normal && r.expectedNormal) {
        const dot =
          r.normal[0] * r.expectedNormal[0] +
          r.normal[1] * r.expectedNormal[1] +
          r.normal[2] * r.expectedNormal[2];
        if (dot < 0.9) {
          misorientedCount++;
          violations.push({
            id: r.id,
            kind: r.kind,
            reason: 'misoriented',
            detail: `normal dot=${dot.toFixed(2)} < 0.90`,
          });
        }
      }

      if (r.anchorType === 'wall' && r.wallAnchor) {
        const wa = r.wallAnchor;
        const nx = wa.normal[0];
        const nz = wa.normal[2];
        const wallFacePlane = nx * wa.wallCenter[0] + nz * wa.wallCenter[2];

        const corners: Array<[number, number]> = [
          [r.boundsMin[0], r.boundsMin[2]],
          [r.boundsMax[0], r.boundsMin[2]],
          [r.boundsMin[0], r.boundsMax[2]],
          [r.boundsMax[0], r.boundsMax[2]],
        ];

        let minDepth = Infinity;
        for (const [cx, cz] of corners) {
          const dAlongN = nx * cx + nz * cz - wallFacePlane;
          if (dAlongN < minDepth) minDepth = dAlongN;
        }
        if (minDepth > 0.05) {
          floatingCount++;
          violations.push({
            id: r.id,
            kind: r.kind,
            reason: 'floating',
            detail: `gapFromWall=${minDepth.toFixed(3)}m > 0.05m`,
          });
        }

        // Lateral & vertical bounds check along wall face tangent
        const tx = -nz;
        const tz = nx;
        const wallCenterT = tx * wa.wallCenter[0] + tz * wa.wallCenter[2];
        let minT = Infinity;
        let maxT = -Infinity;
        for (const [cx, cz] of corners) {
          const tProj = tx * cx + tz * cz - wallCenterT;
          if (tProj < minT) minT = tProj;
          if (tProj > maxT) maxT = tProj;
        }
        const halfLat = wa.maxLateralSpan * 0.5 + 0.04;
        if (minT < -halfLat || maxT > halfLat || r.boundsMin[1] < wa.baseY - 0.08 || r.boundsMax[1] > wa.topY + 0.45) {
          depthOverflowCount++;
          violations.push({
            id: r.id,
            kind: r.kind,
            reason: 'depth_overflow',
            detail: `lat=[${minT.toFixed(2)}, ${maxT.toFixed(2)}] vs ±${halfLat.toFixed(2)}, y=[${r.boundsMin[1].toFixed(2)}, ${r.boundsMax[1].toFixed(2)}]`,
          });
        }
      } else if (r.anchorType === 'roof' && r.roofTopY !== undefined) {
        const gap = r.boundsMin[1] - r.roofTopY;
        if (gap > 0.05) {
          floatingCount++;
          violations.push({
            id: r.id,
            kind: r.kind,
            reason: 'floating',
            detail: `roofGap=${gap.toFixed(3)}m > 0.05m`,
          });
        }
        if (r.roofBoundsMin && r.roofBoundsMax) {
          if (
            r.boundsMin[0] < r.roofBoundsMin[0] - 0.25 ||
            r.boundsMax[0] > r.roofBoundsMax[0] + 0.25 ||
            r.boundsMin[2] < r.roofBoundsMin[1] - 0.25 ||
            r.boundsMax[2] > r.roofBoundsMax[1] + 0.25
          ) {
            depthOverflowCount++;
            violations.push({
              id: r.id,
              kind: r.kind,
              reason: 'depth_overflow',
              detail: 'roof detail overflows roof bounds',
            });
          }
        }
      } else if (r.anchorType === 'ground' && r.groundY !== undefined && !r.allowBelowGround) {
        const pivotErr = Math.abs(r.boundsMin[1] - r.groundY);
        if (pivotErr > 0.025) {
          groundPivotCount++;
          violations.push({
            id: r.id,
            kind: r.kind,
            reason: 'ground_pivot',
            detail: `|minY - groundY|=${pivotErr.toFixed(3)}m > 0.025m`,
          });
        }
      }
    }

    // Check coplanar faces on same wall face (different items occupying identical face depth & overlapping in XY/YZ)
    for (const items of this.wallFaceBoxes.values()) {
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
          const overlapY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
          const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
          if (overlapX > 0.02 && overlapY > 0.02 && overlapZ > 0.02) {
            const nearCoplanar =
              Math.abs(a.maxX - b.maxX) < 0.008 ||
              Math.abs(a.minX - b.minX) < 0.008 ||
              Math.abs(a.maxZ - b.maxZ) < 0.008 ||
              Math.abs(a.minZ - b.minZ) < 0.008;
            if (nearCoplanar) {
              coplanarCount++;
              violations.push({
                id: `${a.id}__${b.id}`,
                kind: 'sign',
                reason: 'coplanar',
                detail: `coplanar face overlap between ${a.id} and ${b.id}`,
              });
            }
          }
        }
      }
    }

    return {
      passed:
        floatingCount === 0 &&
        misorientedCount === 0 &&
        depthOverflowCount === 0 &&
        coplanarCount === 0 &&
        sliverCount === 0 &&
        groundPivotCount === 0,
      totalChecked: this.records.length,
      floatingCount,
      misorientedCount,
      depthOverflowCount,
      coplanarCount,
      sliverCount,
      groundPivotCount,
      violations: violations.slice(0, 24),
    };
  }
}
