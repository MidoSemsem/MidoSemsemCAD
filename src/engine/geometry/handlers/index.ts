import { BoxGeometryRegistry } from '../boxRegistry';
import { DieLineContext } from '../sharedContext';
import { registerCustomImportedHandlers } from './customImportedHandler';
import { registerFoodSpecialtyHandlers } from './foodSpecialtyHandlers';
import { registerTrayHandlers } from './trayHandlers';
import { registerDisplaySpecialtyHandlers } from './displaySpecialtyHandlers';
import { registerBurgerClamshellHandlers } from './burgerClamshellHandlers';
import { registerTubeCartonHandlers } from './tubeCartonHandlers';
import { registerRaisedBackTrayHandlers } from './raisedBackTray';
import { registerGridInsertHandlers } from './gridInsertHandler';
import { registerReferenceMasterHandlers } from './referenceMasterHandlers';
import { registerGussetTray } from './gussetTray';
// OCTAGON HELD (2026-12-16): 22 of his 26 piece-1 segments at the last build check - it does not reach him until the
// second tab is in and _octMatch reads 26 of 26. The handler file stays in the tree, unregistered.
import { registerOctagonTray } from './octagonTray';

export const BOX_GEOMETRY_REGISTRY = new BoxGeometryRegistry<DieLineContext>();

registerCustomImportedHandlers(BOX_GEOMETRY_REGISTRY);
registerFoodSpecialtyHandlers(BOX_GEOMETRY_REGISTRY);
registerTrayHandlers(BOX_GEOMETRY_REGISTRY);
registerDisplaySpecialtyHandlers(BOX_GEOMETRY_REGISTRY);
registerBurgerClamshellHandlers(BOX_GEOMETRY_REGISTRY);
registerTubeCartonHandlers(BOX_GEOMETRY_REGISTRY);
registerRaisedBackTrayHandlers(BOX_GEOMETRY_REGISTRY);
registerGridInsertHandlers(BOX_GEOMETRY_REGISTRY);
registerReferenceMasterHandlers(BOX_GEOMETRY_REGISTRY);
registerGussetTray(BOX_GEOMETRY_REGISTRY);
registerOctagonTray(BOX_GEOMETRY_REGISTRY);

export { BURGER_STYLE_REGISTRY } from './burgerClamshellHandlers';
