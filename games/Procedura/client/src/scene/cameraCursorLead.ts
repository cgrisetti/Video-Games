export const MAX_CAMERA_CURSOR_LEAD = 2.2;
const CURSOR_LEAD_DEADZONE = 1.6;
const CURSOR_LEAD_FACTOR = 0.18;

export interface CursorLeadOffset {
  x: number;
  z: number;
}

/**
 * Computes a bounded cursor-lead camera offset (`<= 2.2` world units) from the local hero
 * toward the live world aim point. Disabled (`{ x: 0, z: 0 }`) during tile placement,
 * countdown/lobby, death, or when the pointer hovers HUD chrome.
 */
export function computeBoundedCursorLead(
  playerX: number,
  playerZ: number,
  aimWorldX: number,
  aimWorldZ: number,
  enabled: boolean,
  maxLead: number = MAX_CAMERA_CURSOR_LEAD,
  out?: CursorLeadOffset
): CursorLeadOffset {
  const target = out ?? { x: 0, z: 0 };
  if (!enabled || maxLead <= 0) {
    target.x = 0;
    target.z = 0;
    return target;
  }

  const dx = aimWorldX - playerX;
  const dz = aimWorldZ - playerZ;
  const dist = Math.hypot(dx, dz);
  if (!Number.isFinite(dist) || dist <= CURSOR_LEAD_DEADZONE) {
    target.x = 0;
    target.z = 0;
    return target;
  }

  const effectiveDist = dist - CURSOR_LEAD_DEADZONE;
  const leadMag = Math.min(maxLead, effectiveDist * CURSOR_LEAD_FACTOR);
  target.x = (dx / dist) * leadMag;
  target.z = (dz / dist) * leadMag;
  return target;
}
