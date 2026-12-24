import type {
  ProductionCategory,
  ProductionKind,
  ScreenGroup,
  VeldLuxProject,
} from './types';
import { productionCategoryOf } from './types';
import { listSceneItems, SceneItem } from './sceneItems';

export type GroupRole = 'screen' | 'folder';

export interface UnifiedTreeNode {
  id: string;
  type: 'group' | 'item';
  name: string;
  parentId: string | null;
  depth: number;
  group?: ScreenGroup;
  item?: SceneItem;
  category?: ProductionCategory;
  children: UnifiedTreeNode[];
  itemCount: number;
  categoryCounts: Record<ProductionCategory, number>;
}

export interface UnifiedTree {
  rootNodes: UnifiedTreeNode[];
  flatNodes: UnifiedTreeNode[];
  categoryTotals: Record<ProductionCategory, number>;
  totalItems: number;
}

export function isProjectionGroup(group: ScreenGroup): boolean {
  return group.role === undefined || group.role === 'screen';
}

export function isProjectorItem(project: VeldLuxProject, itemId: string): boolean {
  return project.projectors.some((p) => p.id === itemId);
}

export function getGroupDescendantGroupIds(
  project: VeldLuxProject,
  groupId: string,
): string[] {
  const result: string[] = [];
  const queue = [groupId];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const children = project.groups.filter((g) => g.parentId === currentId);
    for (const child of children) {
      result.push(child.id);
      queue.push(child.id);
    }
  }
  return result;
}

export function getGroupAllItemIds(
  project: VeldLuxProject,
  groupId: string,
): string[] {
  const groupIds = [groupId, ...getGroupDescendantGroupIds(project, groupId)];
  const groupSet = new Set(groupIds);
  const items = listSceneItems(project);
  return items.filter((item) => groupSet.has(item.groupId)).map((i) => i.id);
}

export function validateMoveToGroup(
  project: VeldLuxProject,
  subjectId: string,
  subjectType: 'item' | 'group',
  targetGroupId: string | null,
): { ok: boolean; error?: string } {
  if (!targetGroupId) {
    return { ok: true };
  }

  const targetGroup = project.groups.find((g) => g.id === targetGroupId);
  if (!targetGroup) {
    return { ok: false, error: 'Grup tujuan tidak ditemukan.' };
  }

  const targetIsProjection = isProjectionGroup(targetGroup);

  if (subjectType === 'item') {
    if (targetIsProjection) {
      const isProj = isProjectorItem(project, subjectId);
      if (!isProj) {
        return {
          ok: false,
          error: 'Grup proyeksi (layar/blend) hanya dapat berisi proyektor.',
        };
      }
    }
    return { ok: true };
  }

  // subjectType === 'group'
  if (targetIsProjection) {
    return {
      ok: false,
      error: 'Grup proyeksi (layar/blend) hanya dapat berisi proyektor, tidak dapat berisi folder/grup.',
    };
  }

  if (subjectId === targetGroupId) {
    return { ok: false, error: 'Tidak dapat memindahkan grup ke dalam dirinya sendiri.' };
  }

  const descendants = getGroupDescendantGroupIds(project, subjectId);
  if (descendants.includes(targetGroupId)) {
    return {
      ok: false,
      error: 'Tidak dapat memindahkan grup ke dalam anak grupnya sendiri.',
    };
  }

  return { ok: true };
}

export function validateGroupRoleChange(
  project: VeldLuxProject,
  groupId: string,
  newRole: GroupRole,
): { ok: boolean; error?: string } {
  if (newRole === 'screen') {
    const childGroups = project.groups.filter((g) => g.parentId === groupId);
    if (childGroups.length > 0) {
      return {
        ok: false,
        error: 'Grup proyeksi (layar/blend) tidak dapat berisi folder/grup lain.',
      };
    }

    const items = listSceneItems(project).filter((i) => i.groupId === groupId);
    const nonProjector = items.find((i) => i.kind !== 'projector');
    if (nonProjector) {
      return {
        ok: false,
        error: 'Grup proyeksi (layar/blend) hanya dapat berisi proyektor.',
      };
    }
  }

  return { ok: true };
}

export function itemCategoryOf(item: SceneItem): ProductionCategory {
  return productionCategoryOf(item.subKind as ProductionKind);
}

export function countItemsByCategory(
  project: VeldLuxProject,
): Record<ProductionCategory, number> {
  const totals: Record<ProductionCategory, number> = {
    display: 0,
    lighting: 0,
    atmosphere: 0,
    audio: 0,
    'control-power': 0,
  };
  const items = listSceneItems(project);
  for (const item of items) {
    const cat = itemCategoryOf(item);
    if (cat in totals) {
      totals[cat]++;
    }
  }
  return totals;
}

export function buildUnifiedTree(
  project: VeldLuxProject,
  filterCategory: ProductionCategory | 'all' = 'all',
): UnifiedTree {
  const allItems = listSceneItems(project);
  const categoryTotals = countItemsByCategory(project);

  const filterCat = filterCategory === 'all' ? null : filterCategory;

  function buildSubtree(parentId: string | null, depth: number): UnifiedTreeNode[] {
    const nodes: UnifiedTreeNode[] = [];

    // Child groups
    const groups = project.groups.filter((g) => (g.parentId ?? null) === parentId);
    for (const group of groups) {
      const childSubtree = buildSubtree(group.id, depth + 1);

      // Direct items in this group
      const groupItems = allItems.filter((i) => i.groupId === group.id);
      const matchingItems = filterCat
        ? groupItems.filter((i) => itemCategoryOf(i) === filterCat)
        : groupItems;

      const itemNodes: UnifiedTreeNode[] = matchingItems.map((item) => {
        const cat = itemCategoryOf(item);
        const cats: Record<ProductionCategory, number> = {
          display: 0,
          lighting: 0,
          atmosphere: 0,
          audio: 0,
          'control-power': 0,
        };
        cats[cat] = 1;
        return {
          id: item.id,
          type: 'item',
          name: item.name,
          parentId: group.id,
          depth: depth + 1,
          item,
          category: cat,
          children: [],
          itemCount: 1,
          categoryCounts: cats,
        };
      });

      const combinedChildren = [...childSubtree, ...itemNodes];

      // Sum counts
      const counts: Record<ProductionCategory, number> = {
        display: 0,
        lighting: 0,
        atmosphere: 0,
        audio: 0,
        'control-power': 0,
      };

      let totalItemCount = 0;
      for (const child of combinedChildren) {
        totalItemCount += child.itemCount;
        for (const c of Object.keys(counts) as ProductionCategory[]) {
          counts[c] += child.categoryCounts[c];
        }
      }

      // If category filter active, only include group if it has matching items/subgroups
      if (filterCat && totalItemCount === 0) {
        continue;
      }

      nodes.push({
        id: group.id,
        type: 'group',
        name: group.name,
        parentId,
        depth,
        group,
        children: combinedChildren,
        itemCount: totalItemCount,
        categoryCounts: counts,
      });
    }

    // Direct items at this parent level (independent items when parentId is null)
    if (parentId === null) {
      const rootItems = allItems.filter((i) => !i.groupId);
      const matchingRootItems = filterCat
        ? rootItems.filter((i) => itemCategoryOf(i) === filterCat)
        : rootItems;

      for (const item of matchingRootItems) {
        const cat = itemCategoryOf(item);
        const cats: Record<ProductionCategory, number> = {
          display: 0,
          lighting: 0,
          atmosphere: 0,
          audio: 0,
          'control-power': 0,
        };
        cats[cat] = 1;

        nodes.push({
          id: item.id,
          type: 'item',
          name: item.name,
          parentId: null,
          depth,
          item,
          category: cat,
          children: [],
          itemCount: 1,
          categoryCounts: cats,
        });
      }
    }

    return nodes;
  }

  const rootNodes = buildSubtree(null, 0);

  const flatNodes: UnifiedTreeNode[] = [];
  function flatten(nodes: UnifiedTreeNode[]) {
    for (const node of nodes) {
      flatNodes.push(node);
      if (node.children && node.children.length > 0) {
        flatten(node.children);
      }
    }
  }
  flatten(rootNodes);

  return {
    rootNodes,
    flatNodes,
    categoryTotals,
    totalItems: allItems.length,
  };
}
