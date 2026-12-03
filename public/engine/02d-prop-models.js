    // =========================================================================
    // ENGINE: MODELOS DE PROPS (pack voxel genérico embutido)
    // =========================================================================
    const PROPS_DATA = (window.__VOXEL_PACKS__ && window.__VOXEL_PACKS__.PROPS_DATA) ? window.__VOXEL_PACKS__.PROPS_DATA : __PROPS_PACK__;
    const propModels = {};
    for (const [key, entry] of Object.entries(PROPS_DATA)) {
      propModels[key] = buildSliceSheet(entry.slices, entry.palette);
    }
