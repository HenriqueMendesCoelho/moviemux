import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const source = (file: string) => readFileSync(file, 'utf8');

test('all primary data tables use the same shared surface without replacing semantic table markup', () => {
  for (const file of [
    'src/core/components/BaseTableCopyDelete.vue',
    'src/modules/administrator/components/AdministratorInviteUserTab.vue',
    'src/modules/administrator/components/AdministratorListUserTab.vue',
    'src/modules/movie/components/MovieTableNotes.vue',
    'src/modules/ranking/components/CollectionRoundReviewTable.vue',
  ]) {
    expect(source(file)).toMatch(/<table[^>]+mm-data-table/);
    expect(source(file)).toContain('<thead>');
    expect(source(file)).toContain('<tbody>');
  }
  const css = source('src/core/ui/data-surface.css');
  expect(css).toContain('border-collapse: separate');
  expect(css).toContain('tr.mm-own-review');
  expect(css).toContain('tr:hover');
  expect(css).toContain('prefers-reduced-motion');
});

test('branded checkbox remains native with checked, disabled, focus and forced color handling', () => {
  const css = source('src/core/ui/data-surface.css');
  expect(css).toContain("input[type='checkbox'].mm-choice");
  expect(css).toContain('input.mm-choice:checked');
  expect(css).toContain('input.mm-choice:focus-visible');
  expect(css).toContain('input.mm-choice:disabled');
  expect(css).toContain('forced-colors: active');
  expect(css).toContain('appearance: auto');
  expect(source('src/modules/ranking/components/RankingMemberRoster.vue')).toMatch(
    /type="checkbox"\s+class="mm-choice"/,
  );
});
