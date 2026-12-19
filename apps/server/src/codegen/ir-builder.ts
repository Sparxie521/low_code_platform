export interface FormField {
  name: string;
  label: string;
  type: string;
  required: boolean;
}

export interface FlowNode {
  id: string;
  name: string;
  type: string;
  assignees: string[];
}

export interface FormIR {
  formFields: FormField[];
}

interface RawField {
  name?: string;
  label?: string;
  type?: string;
  required?: boolean;
}

interface RawNode {
  id?: string;
  name?: string;
  type?: string;
  assignees?: string[];
}

export function buildFormIR(dsl: { fields?: RawField[] }): FormIR {
  const fields = dsl.fields || [];
  const formFields: FormField[] = fields.map((field) => ({
    name: field.name || '',
    label: field.label || '',
    type: field.type || 'input',
    required: field.required || false,
  }));
  return { formFields };
}

export function buildFlowIR(dsl: { nodes?: RawNode[] }): {
  flowNodes: FlowNode[];
} {
  const nodes = dsl.nodes || [];
  const flowNodes: FlowNode[] = nodes.map((node) => ({
    id: node.id || '',
    name: node.name || node.type || '',
    type: node.type || '',
    assignees: node.assignees || [],
  }));
  return { flowNodes };
}
