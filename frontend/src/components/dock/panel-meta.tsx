import type { Component } from 'solid-js';
import Layers from 'lucide-solid/icons/layers';
import Paintbrush from 'lucide-solid/icons/paintbrush';
import SlidersHorizontal from 'lucide-solid/icons/sliders-horizontal';
import ImageIcon from 'lucide-solid/icons/image';
import Palette from 'lucide-solid/icons/palette';
import SwatchBook from 'lucide-solid/icons/swatch-book';
import AlignCenter from 'lucide-solid/icons/align-horizontal-justify-center';
import Settings2 from 'lucide-solid/icons/settings-2';
import Compass from 'lucide-solid/icons/compass';
import History from 'lucide-solid/icons/history';
import type { DockPanelId } from '../../state/dock-store';

/**
 * What a panel is called and its icon — kept apart from panel-registry (which
 * imports every panel) so the panels' own title bars can use it without an
 * import cycle. The icon is the collapsed chip's (v0.271.4); the brush
 * library and brush settings match their header buttons.
 */
export const PANEL_LABEL: Record<DockPanelId, string> = {
  layers: 'Layers',
  brush: 'Brush',
  library: 'Brushes',
  reference: 'Reference',
  color: 'Color',
  palettes: 'Palettes',
  align: 'Transform & Align',
  properties: 'Properties',
  navigator: 'Navigator',
  history: 'Undo History',
};

export const PANEL_ICON: Record<DockPanelId, Component<{ size?: number }>> = {
  layers: Layers,
  brush: SlidersHorizontal,
  library: Paintbrush,
  reference: ImageIcon,
  color: Palette,
  palettes: SwatchBook,
  align: AlignCenter,
  properties: Settings2,
  navigator: Compass,
  history: History,
};
