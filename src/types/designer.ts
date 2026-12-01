export type FieldOption = { label: string; value: string | number };
export type MaterialProp = string | number | boolean | FieldOption[] | null;
export type MaterialDragItem = { type: string; title: string };

export interface PropSchemaField {
  type: 'string' | 'number' | 'boolean' | 'enum';
  title: string;
  enum?: FieldOption[];
  minimum?: number;
  maximum?: number;
}

export interface FieldRule {
  triggerField: string;
  operator: '>' | '<' | '==' | '!=';
  value: string | number | boolean;
  action: 'show' | 'hide' | 'required' | 'readonly';
}

export interface MaterialNode {
  id: string;
  type: string;
  name: string;
  label: string;
  props: Record<string, MaterialProp>;
  visibleWhen?: string;
  computed?: string;
  children?: MaterialNode[];
  rules?: FieldRule[];
}

export interface FormMaterial {
  type: string;
  title: string;
  icon: string;
  defaultProps: Record<string, MaterialProp>;
  propsSchema?: Record<string, PropSchemaField>;
  isContainer?: boolean;
}

export interface DesignerState {
  fields: MaterialNode[];
  selectedId: string | null;
  history: MaterialNode[][];
  historyIndex: number;
  clipboard: MaterialNode | null; // 👈 新增剪贴板
}
