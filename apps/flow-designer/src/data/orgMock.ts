import type { AssigneeConfig } from '../dsl';

/**
 * 用户 / 角色 / 部门 mock 数据
 * 结构与后端约定一致（后端第 3 周接口：User(id, 姓名, 部门 id)、Role(id, 名称)、
 * Department(id, 名称, 上级 id)），后端接口就绪后替换为真实请求即可。
 */

export interface OrgUser {
  id: string;
  name: string;
  deptId: string;
}

export interface OrgRole {
  id: string;
  name: string;
}

export interface OrgDept {
  id: string;
  name: string;
  parentId: string | null;
}

export const DEPARTMENTS: OrgDept[] = [
  { id: 'd-root', name: '信息中心', parentId: null },
  { id: 'd-1', name: '教务部', parentId: 'd-root' },
  { id: 'd-2', name: '设备管理部', parentId: 'd-root' },
  { id: 'd-3', name: '研究生院', parentId: 'd-root' },
];

export const USERS: OrgUser[] = [
  { id: 'u-1001', name: '审批员甲', deptId: 'd-1' },
  { id: 'u-1002', name: '审批员乙', deptId: 'd-1' },
  { id: 'u-2001', name: '审批员丙', deptId: 'd-2' },
  { id: 'u-2002', name: '审批员丁', deptId: 'd-2' },
  { id: 'u-3001', name: '审批员戊', deptId: 'd-3' },
  { id: 'u-3002', name: '审批员己', deptId: 'd-3' },
];

export const ROLES: OrgRole[] = [
  { id: 'dept_leader', name: '部门负责人' },
  { id: 'device_admin', name: '设备管理员' },
  { id: 'academic_advisor', name: '研究生导师' },
  { id: 'dean', name: '院长' },
];

/**
 * 流程绑定的表单字段（与表单 DSL v1 对齐，后端接入后从表单 DSL 读取）。
 * 除 name / label 外均为可选：主应用通过 iframe 传入时若带 type / required /
 * options / rules，设计器会保留并用于展示与条件配置。
 */
export interface FormFieldOption {
  label: string;
  value: string;
}

export interface FormField {
  name: string;
  label: string;
  /** 控件类型：text / textarea / number / date / daterange / select / radio / checkbox ... */
  type?: string;
  required?: boolean;
  /** 下拉、单选、多选的可选值；允许纯字符串简写 */
  options?: Array<string | FormFieldOption>;
  /** 校验规则，原样透传，设计器不解析 */
  rules?: unknown;
}

export const FORM_FIELDS: FormField[] = [
  { name: 'applicant', label: '申请人', type: 'text', required: true },
  { name: 'deviceName', label: '设备名称', type: 'text', required: true },
  { name: 'days', label: '延期天数', type: 'number', required: true },
  { name: 'reason', label: '延期理由', type: 'textarea' },
  { name: 'value', label: '设备价值(元)', type: 'number' },
  { name: 'period', label: '借用时间', type: 'daterange' },
];

const USER_MAP = new Map(USERS.map((u) => [u.id, u]));
const ROLE_MAP = new Map(ROLES.map((r) => [r.id, r]));

/** 审批人配置的可读摘要，用于节点卡片和配置面板展示 */
export function describeAssignee(a: AssigneeConfig | undefined): string {
  if (!a) return '未配置审批人';
  switch (a.source) {
    case 'user':
      return USER_MAP.get(a.value ?? '')?.name ?? '指定某人（未选择）';
    case 'role':
      return ROLE_MAP.get(a.value ?? '')?.name ?? (a.value || '指定角色（未选择）');
    case 'department':
      return a.value ? `部门：${a.value}` : '部门（未选择）';
    case 'catalog':
      return a.value ? `审批人来源：${a.value}` : '审批人来源（未选择）';
    case 'deptLeader':
      return '发起人部门负责人';
    case 'formField':
      return a.value?.trim() ? `表单字段：${a.value}` : '表单字段（未填写）';
  }
}
