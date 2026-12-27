import type { BoundingBox } from '../types/dieline';

export interface MaterialCostConfig {
  costPerSqm: number; // Raw board cost per square meter (m²)
  currency: string; // e.g., 'EGP', 'USD', 'EUR', 'SAR'
  runQuantity: number; // Production batch quantity (boxes)
}

export interface MaterialCostBreakdown {
  blankAreaSqm: number;
  singleBlankCost: number;
  effectiveCostPerBox: number;
  batchAreaSqm: number;
  batchMaterialCost: number;
}

const STORAGE_KEY = 'crashlock_cad_material_cost_v1';

export const DEFAULT_MATERIAL_COST_CONFIG: MaterialCostConfig = {
  costPerSqm: 25,
  currency: 'EGP',
  runQuantity: 1000,
};

export function loadMaterialCostConfig(): MaterialCostConfig {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_MATERIAL_COST_CONFIG };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MATERIAL_COST_CONFIG };
    const parsed = JSON.parse(raw) as Partial<MaterialCostConfig>;
    return {
      costPerSqm:
        typeof parsed.costPerSqm === 'number' && Number.isFinite(parsed.costPerSqm) && parsed.costPerSqm >= 0
          ? parsed.costPerSqm
          : DEFAULT_MATERIAL_COST_CONFIG.costPerSqm,
      currency:
        typeof parsed.currency === 'string' && parsed.currency.trim().length > 0
          ? parsed.currency.trim().slice(0, 8)
          : DEFAULT_MATERIAL_COST_CONFIG.currency,
      runQuantity:
        typeof parsed.runQuantity === 'number' && Number.isFinite(parsed.runQuantity) && parsed.runQuantity >= 1
          ? Math.round(parsed.runQuantity)
          : DEFAULT_MATERIAL_COST_CONFIG.runQuantity,
    };
  } catch {
    return { ...DEFAULT_MATERIAL_COST_CONFIG };
  }
}

export function saveMaterialCostConfig(config: MaterialCostConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota or iframe privacy errors
  }
}

/**
 * Compute raw material cost from single die-line blank bounding footprint (m²).
 */
export function calculateMaterialCost(
  blankBounds: BoundingBox,
  config: MaterialCostConfig
): MaterialCostBreakdown {
  const safeCostPerSqm = Math.max(0, Number.isFinite(config.costPerSqm) ? config.costPerSqm : 0);
  const safeQty = Math.max(1, Math.round(Number.isFinite(config.runQuantity) ? config.runQuantity : 1000));

  const blankAreaSqm = Math.max(0, (blankBounds.width * blankBounds.height) / 1_000_000);
  const singleBlankCost = blankAreaSqm * safeCostPerSqm;
  const batchAreaSqm = blankAreaSqm * safeQty;

  return {
    blankAreaSqm,
    singleBlankCost,
    effectiveCostPerBox: singleBlankCost,
    batchAreaSqm,
    batchMaterialCost: singleBlankCost * safeQty,
  };
}
