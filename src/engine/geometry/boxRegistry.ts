import { BoxType, ComputedDieLine, DieLineParams } from '../../types/dieline';

export type BoxGeometryFamily =
  | 'tube'
  | 'tray'
  | 'tri'
  | 'burger'
  | 'food'
  | 'bag'
  | 'insert'
  | 'specialty'
  | 'imported';

export type BoxGeometryBuilder<TCtx = unknown> = (
  ctx: TCtx,
  raw: DieLineParams
) => ComputedDieLine;

export interface BoxRegistryEntry<TCtx = unknown> {
  id: BoxType;
  family: BoxGeometryFamily;
  label: string;
  build: BoxGeometryBuilder<TCtx>;
}

/**
 * Modular Registry-Based Geometry Dispatcher.
 * Replaces monolithic if/else chains in computeDieLine with isolated,
 * independently testable per-box-type registration functions.
 */
export class BoxGeometryRegistry<TCtx = unknown> {
  private readonly handlers = new Map<BoxType, BoxRegistryEntry<TCtx>>();

  register(
    types: BoxType | readonly BoxType[],
    meta: { family: BoxGeometryFamily; label: string },
    build: BoxGeometryBuilder<TCtx>
  ): void {
    const list = Array.isArray(types) ? types : [types];
    for (const id of list) {
      this.handlers.set(id, {
        id,
        family: meta.family,
        label: meta.label,
        build,
      });
    }
  }

  get(boxType: BoxType): BoxRegistryEntry<TCtx> | undefined {
    return this.handlers.get(boxType);
  }

  has(boxType: BoxType): boolean {
    return this.handlers.has(boxType);
  }

  list(): BoxRegistryEntry<TCtx>[] {
    return Array.from(this.handlers.values());
  }

  dispatch(
    boxType: BoxType,
    ctx: TCtx,
    raw: DieLineParams,
    fallbackType?: BoxType
  ): ComputedDieLine {
    const entry = this.handlers.get(boxType) ?? (fallbackType ? this.handlers.get(fallbackType) : undefined);
    if (!entry) {
      throw new Error(
        `MidoSemsemCAD: box type "${boxType}" is not supported. No geometry was computed.`
      );
    }
    return entry.build(ctx, raw);
  }
}
