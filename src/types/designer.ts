export interface PropSchemaField {
  type: 'string' | 'number' | 'boolean' | 'enum';
  title: string;
  enum?: { label: string; value: any }[];
  minimum?: number;
  maximum?: number;
}

export interface FieldRule {
  triggerField: string;
  operator: '>' | '<' | '==' | '!=';
  value: any;
  action: 'show' | 'hide' | 'required' | 'readonly';
}

export interface MaterialNode {
  id: string;
  type: string;
  name: string;
  label: string;
  props: Record<string, any>;
  visibleWhen?: string;
  computed?: string;
  children?: MaterialNode[];
  rules?: FieldRule[];
}

export interface FormMaterial {
  type: string;
  title: string;
  icon: string;
  defaultProps: Record<string, any>;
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