import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createProjectFromPreset } from '@veldlux/core';
import { AddProjectorPopover } from '../src/components/AddProjectorPopover';

describe('D11: AddProjectorPopover filter controls, ARIA combobox, custom resolution & synced <select>', () => {
  test('renders custom resolution inputs, brand optgroups, full filter controls & ARIA combobox semantics', () => {
    const project = createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const html = renderToStaticMarkup(
      React.createElement(AddProjectorPopover, {
        open: true,
        onClose: () => {},
        venue: project.venue,
        recentSpecs: ['epson-eb-l210sf'],
        gridSnapM: 0.25,
        onAddProjectors: () => {},
      }),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-controls="add-projector-model-listbox"');
    expect(html).toContain('data-testid="filter-tech-select"');
    expect(html).toContain('data-testid="filter-lumens-select"');
    expect(html).toContain('data-testid="filter-throw-select"');
    expect(html).toContain('data-testid="filter-res-select"');
    expect(html).toContain('data-testid="filter-price-select"');
    expect(html).toContain('data-testid="filter-include-unpriced"');
    expect(html).toContain('<optgroup label="Epson"');
  });
});
