/** Opens controls below the pet, preserving its top-right position where the display has room. */
/** @param {import('electron').Rectangle} bounds
 * @param {import('electron').Rectangle} area
 * @param {boolean} expanded @param {number} [scale] */
function fitWindow(bounds, area, expanded, scale = 1) {
  const width = Math.min(expanded ? 374 : Math.round(24 + 180 * scale), area.width);
  const height = Math.min(Math.round((expanded ? 554 : 24) + 140 * scale), area.height);
  return { width, height,
    x: Math.max(area.x, Math.min(bounds.x + bounds.width - width, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
  };
}

module.exports = { fitWindow };
