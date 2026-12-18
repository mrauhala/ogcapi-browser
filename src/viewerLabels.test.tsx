import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import DraggableMapPanel from './DraggableMapPanel';
import { SortableLayerItem } from './LayerManager';
import { SearchContent } from './search/SearchContent';
import type { Collection } from './types/api';

vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: { isValid: true, errors: null } }) }));
vi.mock('./CollectionInfo', () => ({ default: () => null }));

describe('the map collection panel', () => {
  it('names its expand button by what it does', () => {
    const html = renderToStaticMarkup(<DraggableMapPanel collection={{ id: 'a', links: [] } as unknown as Collection} />);
    expect(html).toContain('aria-label="Expand the panel"');
  });
});

describe('the layer manager', () => {
  it('names each opacity slider after its layer', () => {
    const layer = { url: 'https://a.example/x', title: 'Rain', visible: true, opacity: 0.5 };
    const html = renderToStaticMarkup(
      <DndContext>
        <SortableContext items={['a']}>
          <SortableLayerItem id="a" layer={layer as never} index={0} isFirst onVisibilityToggle={() => {}} onDelete={() => {}} onOpacityChange={() => {}} />
        </SortableContext>
      </DndContext>,
    );
    expect(html).toContain('aria-label="Opacity of Rain"');
  });
});

describe('the search items pager', () => {
  it('names its previous and next buttons', () => {
    const props = {
      query: '', activeTab: 'items', filters: new Set(), filteredServices: [], filteredCollections: [], filteredItems: [], filteredLocations: [],
      itemsLoading: false, itemsError: null, itemsOffset: 10, itemsTotal: 40, itemsPageSize: 10, itemsPageCount: 10,
      itemFilters: [], loadedItems: [], isDesktop: false, inputRef: { current: null }, listRef: { current: null }, virtualListRef: { current: null },
    };
    const html = renderToStaticMarkup(<SearchContent {...(props as unknown as Parameters<typeof SearchContent>[0])} />);
    // The button itself is named, and its wrapper carries the tooltip: a disabled button can't
    // (the button's emotion styles may come between them)
    for (const name of ['Previous page', 'Next page']) {
      expect(html).toMatch(new RegExp(`<span[^>]*aria-label="${name}"[^>]*>(<style[^>]*>[^<]*</style>)*<button[^>]*aria-label="${name}"`));
    }
  });
});
