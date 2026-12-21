import type { MaterialNode } from '../types/designer';

export function withDefaultMaterialProps(fields: MaterialNode[]): MaterialNode[] {
  return fields.map((field) => ({
    ...field,
    props: field.props ?? {},
    ...(field.children ? { children: withDefaultMaterialProps(field.children) } : {}),
  }));
}

export const findNode = (nodes: MaterialNode[], id: string): MaterialNode | null => {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.children) {
      const found = findNode(node.children, id);
      if (found) return found;
    }
  }
  return null;
};

export const removeNode = (nodes: MaterialNode[], id: string): MaterialNode[] => {
  return nodes
    .filter((n) => n.id !== id)
    .map((n) => (n.children ? { ...n, children: removeNode(n.children, id) } : n));
};

export const updateNode = (
  nodes: MaterialNode[],
  id: string,
  changes: Partial<MaterialNode>,
): MaterialNode[] => {
  return nodes.map((n) => {
    if (n.id === id) return { ...n, ...changes };
    if (n.children) return { ...n, children: updateNode(n.children, id, changes) };
    return n;
  });
};

export const CONTAINER_TYPES = ['group', 'grid'];
export const isContainerType = (type: string) => CONTAINER_TYPES.includes(type);
// 生成防冲突的副本名
export const generateCopyName = (baseName: string, allFields: MaterialNode[]): string => {
  let maxCopy = 0;
  const regex = new RegExp(`^${baseName}_copy(\\d*)$`);

  const checkName = (nodes: MaterialNode[]) => {
    nodes.forEach((n) => {
      const match = n.name.match(regex);
      if (match) {
        const num = match[1] ? parseInt(match[1], 10) : 1;
        if (num > maxCopy) maxCopy = num;
      }
      if (n.children) checkName(n.children);
    });
  };
  checkName(allFields);

  return `${baseName}_copy${maxCopy === 0 ? 1 : maxCopy + 1}`;
};
