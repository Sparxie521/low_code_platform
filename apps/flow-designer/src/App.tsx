import { useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import NodePanel from './components/NodePanel';
import FlowCanvas, {
  defaultNodes,
  defaultEdges,
  type FlowCanvasFocusTarget,
} from './components/FlowCanvas';
import JsonPanel from './components/JsonPanel';
import NodeConfigPanel from './components/NodeConfigPanel';
import EdgeConfigPanel from './components/EdgeConfigPanel';
import ProgressModal from './components/ProgressModal';
import DebugModal from './components/DebugModal';
import { autoLayout } from './layout';
import {
  fromFlowDSL,
  toFlowDSL,
  validateFlowDSL,
  type FlowCanvasEdge,
  type FlowCanvasEdgeData,
  type FlowCanvasNode,
  type FlowCanvasNodeData,
  type FlowDSL,
  type FlowMeta,
} from './dsl';
import {
  clearDraft,
  getApiBase,
  getFormFields,
  initRuntimeConfigBridge,
  getUserId,
  loadDraft,
  onRuntimeConfigChange,
  persistRuntimeConfig,
  saveDraft,
} from './config';
import type { FormField } from './data/orgMock';
import { equipmentForm, isEquipmentExample, restoreEquipmentTypes } from './data/equipmentForm';
import { ApiClientError, requestJSON } from './api/errors';

/** 统一错误展示：契约错误带 code / requestId / Retry-After */
function describeError(error: unknown): string {
  if (error instanceof ApiClientError) return error.toDisplay();
  return error instanceof Error ? error.message : String(error);
}

type FlowDefResp = { id?: number; revision?: number; version?: number };

type BoundField = FormField & { children?: BoundField[] };

// 绑定的表单保留完整的分组和栅格树，条件表达式引用的是树内的字段名。
function collectFieldNames(fields: BoundField[]): string[] {
  const names: string[] = [];
  const visit = (items: BoundField[]) => {
    for (const field of items) {
      if (field?.name) names.push(field.name);
      if (Array.isArray(field?.children)) visit(field.children);
    }
  };
  visit(fields);
  return names;
}

function putFlowDef(apiBase: string, id: number, baseRevision: number, dsl: FlowDSL) {
  return requestJSON<FlowDefResp>(`${apiBase}/api/flow-definitions/${id}`, {
    method: 'PUT',
    body: { ...dsl, baseRevision },
  });
}

export default function App() {
  const [formFields, setFormFields] = useState<FormField[]>(getFormFields);
  const [apiBase, setApiBase] = useState<string>(getApiBase);

  // mount 时把 URL 里的 ?api / ?fields 写入 localStorage；
  // 同时挂 postMessage 桥接，主应用推送新配置后立即刷新字段列表
  useEffect(() => {
    persistRuntimeConfig();
    setFormFields(getFormFields());
    setApiBase(getApiBase());

    const offBridge = initRuntimeConfigBridge();
    const offConfig = onRuntimeConfigChange(() => {
      setFormFields(getFormFields());
      setApiBase(getApiBase());
    });

    return () => {
      offBridge();
      offConfig();
    };
  }, []);

  // 本地草稿（刷新 / 重开浏览器后恢复上次编辑）
  const initialDraft = useMemo(loadDraft, []);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [nodes, setNodes] = useState<FlowCanvasNode[]>(initialDraft?.nodes ?? defaultNodes);
  const [edges, setEdges] = useState<FlowCanvasEdge[]>(initialDraft?.edges ?? defaultEdges);
  const [dsl, setDsl] = useState<FlowDSL | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FlowCanvasFocusTarget | null>(null);
  const focusRequestId = useRef(0);
  const [progressOpen, setProgressOpen] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);
  const [meta, setMeta] = useState<FlowMeta>(
    initialDraft?.meta ?? {
      id: 'flow_demo',
      name: '设备借用审批流程',
      version: 1,
    },
  );
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [restoredAt, setRestoredAt] = useState<string | null>(initialDraft?.savedAt ?? null);
  /**
   * 后端返回的数字主键（数据库 id），与 DSL 里的字符串 id 无关。
   * 首次保存走 POST → 后端创建 → 拿到数字 id → 缓存下来。
   * 后续保存/发布走 PUT /api/flow-definitions/:数字id 做覆盖。
   */
  const [server, setServer] = useState(initialDraft?.server);
  const user = getUserId();
  const draftParams = new URLSearchParams(window.location.search);
  const draftFlowId = Number(draftParams.get('draftFlowId'));
  const draftFormId = Number(draftParams.get('draftFormId'));
  // 宿主发送身份前可能已加载指定草稿。保留该草稿的版本，写入权限由服务端校验。
  const activeServer =
    server?.api === apiBase &&
    (server.user === user || (draftFlowId > 0 && server.id === draftFlowId && draftFormId > 0))
      ? server
      : undefined;
  const savedFlowDefId = activeServer?.id ?? null;
  const savedRevision = activeServer?.revision ?? 0;
  const formInput = useRef<HTMLInputElement>(null);
  const [boundForm, setBoundForm] = useState(initialDraft?.boundForm);
  useEffect(() => {
    // 兼容已打开的旧示例和浏览器中恢复的草稿，保留流程节点及服务端修订号。
    if (meta.id === 'equipment_borrow') {
      setBoundForm((current) => current && restoreEquipmentTypes(current));
    }
    const receiveForm = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) return;
      if (event.data?.type !== 'flow-designer:init') return;
      const form = event.data.payload?.form;
      if (form && typeof form.name === 'string' && Array.isArray(form.fields)) {
        setBoundForm((current) => {
          // 主工作台刷新时会自动推送画布，避免覆盖示例自己绑定的字段。
          if (
            meta.id === 'equipment_borrow' &&
            isEquipmentExample(current) &&
            !new URLSearchParams(window.location.search).has('draftFormId')
          )
            return current;
          return JSON.stringify(current) === JSON.stringify(form) ? current : form;
        });
      }
    };
    window.addEventListener('message', receiveForm);
    return () => window.removeEventListener('message', receiveForm);
  }, [meta.id]);
  const [publishedFormId, setPublishedFormId] = useState<number | undefined>(
    initialDraft?.publishedFormId,
  );
  useEffect(() => {
    if (!Number.isSafeInteger(draftFlowId) || draftFlowId <= 0) return;
    if (!Number.isSafeInteger(draftFormId) || draftFormId <= 0) return;
    setPublishedFormId(draftFormId);
    if (server?.id === draftFlowId) return;
    const controller = new AbortController();
    void requestJSON<{ id: number; revision: number; formRef: number; dslJson: FlowDSL }>(
      `${apiBase}/api/flow-definitions/${draftFlowId}`,
      { signal: controller.signal },
    )
      .then((row) => {
        if (controller.signal.aborted) return;
        if (row.formRef !== draftFormId) throw new Error('应用流程和表单不匹配');
        const next = fromFlowDSL(row.dslJson);
        setNodes(autoLayout(next.nodes, next.edges));
        setEdges(next.edges);
        setMeta(next.meta);
        setServer({ api: apiBase, user, id: row.id, revision: row.revision });
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setSaveMsg(`打开应用流程失败：${describeError(error)}`);
      });
    return () => controller.abort();
  }, [apiBase, draftFlowId, draftFormId, server?.id, user]);

  const effectiveFields = boundForm?.fields ?? formFields;
  const formFieldNames = useMemo(() => collectFieldNames(effectiveFields), [effectiveFields]);
  const openRemote = async () => {
    const input = window.prompt('输入服务端草稿 ID');
    if (!input?.trim()) return;

    setSaving(true);
    try {
      const result = await requestJSON<
        FlowDSL | { id: number; revision: number; dslJson: FlowDSL }
      >(`${apiBase}/api/flow-definitions/${encodeURIComponent(input.trim())}`);
      const row = 'dslJson' in result ? result : undefined;
      const flow = 'dslJson' in result ? result.dslJson : result;
      if (String(result.id) !== input.trim()) throw new Error('草稿 ID 不匹配');
      const next = fromFlowDSL(flow);
      setNodes(autoLayout(next.nodes, next.edges));
      setEdges(next.edges);
      setMeta(next.meta);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setDsl(flow);
      setErrors(validateFlowDSL(flow, formFieldNames));
      setServer(row ? { api: apiBase, user, id: row.id, revision: row.revision } : undefined);
      setBoundForm(undefined);
      setPublishedFormId(undefined);
      setSaveMsg(`已打开草稿 #${result.id}，版本 ${flow.version}`);
    } catch (error) {
      setSaveMsg(`打开失败：${describeError(error)}`);
    } finally {
      setSaving(false);
    }
  };
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishErrors, setPublishErrors] = useState<string[]>([]);
  const [debugOpen, setDebugOpen] = useState(false);

  // 画布每次变更后节流写入本地草稿，刷新可继续编辑
  useEffect(() => {
    const persist = () => saveDraft({ nodes, edges, meta, server, boundForm, publishedFormId });
    const timer = window.setTimeout(persist, 600);
    window.addEventListener('pagehide', persist);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', persist);
    };
  }, [nodes, edges, meta, server, boundForm, publishedFormId]);

  const exportDSL = () => {
    const result = toFlowDSL(nodes, edges, meta);
    setDsl(result);
    setErrors(validateFlowDSL(result, formFieldNames));
  };

  /** 服务端修订冲突时保留本地编辑，由用户决定是否重新打开。 */
  const saveDSL = async () => {
    const dslResult = toFlowDSL(nodes, edges, meta);
    const errs = validateFlowDSL(dslResult, formFieldNames);
    if (errs.length > 0) {
      setErrors(errs);
      setDsl(dslResult);
      setSaveMsg('DSL 有校验错误，已在下方 JSON 面板显示');
      return;
    }
    setSaving(true);
    setSaveMsg(null);
    try {
      let body: FlowDefResp;
      if (savedFlowDefId === null) {
        // 首次保存：POST 新建
        body = await requestJSON<FlowDefResp>(`${apiBase}/api/flow-definitions`, {
          method: 'POST',
          body: dslResult,
        });
      } else {
        // 提交已打开版本的修订号，服务端拒绝过期写入。
        body = await putFlowDef(apiBase, savedFlowDefId, savedRevision, dslResult);
      }
      const newId = typeof body.id === 'number' ? body.id : savedFlowDefId;
      const newRev = typeof body.revision === 'number' ? body.revision : savedRevision + 1;
      const newVersion = Number(body.version ?? newRev);
      if (typeof newId === 'number') setServer({ api: apiBase, user, id: newId, revision: newRev });
      setMeta((m) => ({ ...m, version: newVersion }));
      setSaveMsg(`保存成功 ✓（${newId ?? dslResult.id} v${newVersion}）`);
    } catch (e) {
      setSaveMsg(`保存失败：${describeError(e)}`);
    } finally {
      setSaving(false);
      setDsl(dslResult);
      setErrors([]);
    }
  };

  const checkPublish = (result: FlowDSL) => {
    const issues = validateFlowDSL(result, formFieldNames);
    if (!boundForm) issues.push('请先绑定表单 JSON');
    return issues;
  };

  /** 发布前检查：汇总全部阻断项，有阻断项不允许发布 */
  const openPublishCheck = () => {
    const result = toFlowDSL(nodes, edges, meta);
    const errs = checkPublish(result);
    setDsl(result);
    setErrors(errs);
    setPublishErrors(errs);
    setPublishOpen(true);
  };

  /** 定义保存成功后，使用绑定表单和流程快照发布应用。 */
  const publish = async () => {
    const next = toFlowDSL(nodes, edges, { ...meta, version: meta.version + 1 });
    const errs = checkPublish(next);
    setPublishErrors(errs);
    if (errs.length > 0) {
      return;
    }
    setSaving(true);
    try {
      let resp: FlowDefResp;
      if (savedFlowDefId === null) {
        resp = await requestJSON<FlowDefResp>(`${apiBase}/api/flow-definitions`, {
          method: 'POST',
          body: next,
        });
      } else {
        resp = await putFlowDef(apiBase, savedFlowDefId, savedRevision, next);
      }
      const newId = typeof resp.id === 'number' ? resp.id : savedFlowDefId;
      const newRev = typeof resp.revision === 'number' ? resp.revision : savedRevision + 1;
      const newVersion = Number(resp.version ?? newRev);
      if (typeof newId === 'number') setServer({ api: apiBase, user, id: newId, revision: newRev });
      setMeta((m) => ({ ...m, version: newVersion }));
      if (typeof newId !== 'number') {
        await requestJSON(`${apiBase}/api/published-apps`, {
          method: 'POST',
          body: { name: next.name, form: boundForm, flow: { ...next, version: newVersion } },
        });
        if (window.parent !== window) {
          window.parent.postMessage({ type: 'flow-designer:published' }, '*');
        }
        setSaveMsg(`已发布「${next.name}」`);
        setPublishOpen(false);
        return;
      }
      const formId =
        publishedFormId ??
        (
          await requestJSON<{ id: number }>(`${apiBase}/api/forms`, {
            method: 'POST',
            body: { name: boundForm!.name, dslJson: boundForm },
          })
        ).id;
      setPublishedFormId(formId);
      await requestJSON(`${apiBase}/api/publish`, {
        method: 'POST',
        body: { formId, flowId: newId, appKey: `flow:${newId}` },
      });
      if (window.parent !== window) {
        window.parent.postMessage({ type: 'flow-designer:published' }, '*');
      }
      setSaveMsg(`已发布「${next.name}」`);
      setPublishOpen(false);
    } catch (e) {
      setSaveMsg(`应用发布失败：${describeError(e)}`);
    } finally {
      setSaving(false);
    }
  };

  /** 草稿重开：导入之前导出的 FlowDSL 文件 */
  const handleImportFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as FlowDSL;
      if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
        throw new Error('不是合法的 FlowDSL 文件（缺少 nodes / edges）');
      }
      const next = fromFlowDSL(parsed);
      const normalized = toFlowDSL(next.nodes, next.edges, next.meta);
      const problems = validateFlowDSL(normalized, formFieldNames);
      if (problems.length) throw new Error(problems.join('；'));
      setNodes(autoLayout(next.nodes, next.edges));
      setEdges(next.edges);
      setMeta(next.meta);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setDsl(normalized);
      setErrors([]);
      setSaveMsg(`已导入 ${parsed.name || parsed.id}（v${parsed.version}）`);
      // 新 DSL 对应后端新记录，清掉上一份的数据库 id / revision，下次保存走 POST 新建
      setServer(undefined);
      setBoundForm(undefined);
      setPublishedFormId(undefined);
    } catch (e) {
      setSaveMsg(`导入失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** 清空草稿，回到空白画布 */
  const resetToBlank = () => {
    clearDraft();
    setNodes(defaultNodes);
    setEdges(defaultEdges);
    setDsl(null);
    setErrors([]);
    setRestoredAt(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    // 空白画布未绑定任何后端记录，下次保存走 POST 新建
    setServer(undefined);
    setBoundForm(undefined);
    setPublishedFormId(undefined);
    setSaveMsg('已清空草稿');
  };

  const loadExample = () => {
    if (nodes.length > 2 && !window.confirm('载入示例会替换当前画布，确定继续吗？')) return;
    const exampleNodes: FlowCanvasNode[] = [
      {
        id: 'start',
        type: 'designer',
        position: { x: 0, y: 350 },
        data: { nodeType: 'start', label: '开始' },
      },
      {
        id: 'mentor',
        type: 'designer',
        position: { x: 240, y: 350 },
        data: {
          nodeType: 'userTask',
          label: '导师审批',
          assignee: { source: 'user', value: 'u-3001' },
          fieldPermissions: [{ field: 'deviceName', readonly: true }],
          reject: { enabled: true, target: 'initiator' },
        },
      },
      {
        id: 'value',
        type: 'designer',
        position: { x: 500, y: 350 },
        data: { nodeType: 'exclusiveGateway', label: '价值分支' },
      },
      {
        id: 'leader',
        type: 'designer',
        position: { x: 740, y: 110 },
        data: {
          nodeType: 'userTask',
          label: '院系领导审批',
          assignee: { source: 'user', value: 'u-1002' },
          fieldPermissions: [{ field: 'value', readonly: true }],
          reject: { enabled: true, target: 'previous' },
        },
      },
      {
        id: 'days',
        type: 'designer',
        position: { x: 1000, y: 350 },
        data: { nodeType: 'exclusiveGateway', label: '天数分支' },
      },
      {
        id: 'cc',
        type: 'designer',
        position: { x: 1250, y: 110 },
        data: {
          nodeType: 'cc',
          label: '抄送实验中心主任',
          ccTo: [{ source: 'user', value: 'u-1002' }],
        },
      },
      {
        id: 'sign',
        type: 'designer',
        position: { x: 1510, y: 350 },
        data: {
          nodeType: 'countersign',
          label: '管理员与设备负责人会签',
          countersign: {
            assignees: [
              { source: 'user', value: 'u-2001' },
              { source: 'user', value: 'u-2002' },
            ],
            policy: { mode: 'all', rejectPolicy: 'oneVoteVeto' },
          },
        },
      },
      {
        id: 'end',
        type: 'designer',
        position: { x: 1800, y: 350 },
        data: { nodeType: 'end', label: '结束' },
      },
    ];
    const exampleEdges: FlowCanvasEdge[] = [
      { id: 'e1', source: 'start', target: 'mentor' },
      { id: 'e2', source: 'mentor', target: 'value' },
      {
        id: 'e3',
        source: 'value',
        target: 'leader',
        data: {
          mode: 'rule',
          condition: 'value > 50000',
          rule: { field: 'value', operator: '>', value: '50000' },
        },
      },
      { id: 'e4', source: 'value', target: 'days', data: { isDefault: true } },
      { id: 'e5', source: 'leader', target: 'days' },
      {
        id: 'e6',
        source: 'days',
        target: 'cc',
        data: {
          mode: 'rule',
          condition: 'days > 7',
          rule: { field: 'days', operator: '>', value: '7' },
        },
      },
      { id: 'e7', source: 'days', target: 'sign', data: { isDefault: true } },
      { id: 'e8', source: 'cc', target: 'sign' },
      { id: 'e9', source: 'sign', target: 'end' },
    ];
    setNodes(autoLayout(exampleNodes, exampleEdges));
    setEdges(exampleEdges);
    setMeta({ id: 'equipment_borrow', name: '设备借用审批流程', version: 1 });
    setBoundForm(equipmentForm);
    setServer(undefined);
    setPublishedFormId(undefined);
    setDsl(null);
    setErrors([]);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setSaveMsg('已载入设备借用示例，可继续编辑');
  };

  /** 源码 → 画布：解析失败时保留原画布，只返回错误提示 */
  const applySource = (text: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(text) as FlowDSL;
      if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
        return { ok: false, message: 'DSL 缺少 nodes / edges' };
      }
      const next = fromFlowDSL(parsed);
      const normalized = toFlowDSL(next.nodes, next.edges, next.meta);
      const problems = validateFlowDSL(normalized, formFieldNames);
      if (problems.length) throw new Error(problems.join('；'));
      setNodes(autoLayout(next.nodes, next.edges));
      setEdges(next.edges);
      setMeta(next.meta);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setDsl(normalized);
      setErrors([]);
      return { ok: true, message: '已应用到画布' };
    } catch (e) {
      return { ok: false, message: `解析失败：${e instanceof Error ? e.message : String(e)}` };
    }
  };

  /** 配置面板修改节点 data（审批人 / 会签 / 驳回 / 字段权限 / 名称） */
  const updateNodeData = (id: string, patch: Partial<FlowCanvasNodeData>) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));
  };

  /** 连线配置修改：条件 / 默认分支 / 规则 */
  const updateEdgeData = (id: string, patch: Partial<FlowCanvasEdgeData>) => {
    setEdges((es) =>
      es.map((e) => (e.id === id ? { ...e, data: { ...(e.data ?? {}), ...patch } } : e)),
    );
  };

  const deleteEdge = (id: string) => {
    setEdges((es) => es.filter((e) => e.id !== id));
    setSelectedEdgeId(null);
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;
  // 键盘删除节点/连线后，选中态可能残留，用实际存在的对象兜底
  const activeNodeId = selectedNode?.id ?? null;
  const activeEdgeId = selectedEdge?.id ?? null;
  const edgeSource = selectedEdge
    ? (nodes.find((n) => n.id === selectedEdge.source) ?? null)
    : null;
  const edgeTarget = selectedEdge
    ? (nodes.find((n) => n.id === selectedEdge.target) ?? null)
    : null;
  const gatewayOuts = selectedEdge ? edges.filter((e) => e.source === selectedEdge.source) : [];
  const edgePriority =
    selectedEdge == null ? 0 : gatewayOuts.findIndex((e) => e.id === selectedEdge.id) + 1;

  const getPublishErrorTarget = (
    issue: string,
  ): Pick<FlowCanvasFocusTarget, 'kind' | 'id'> | null => {
    const nodeLabel = (node: FlowCanvasNode) => `${node.data.label}(${node.id})`;
    const edge = edges.find((candidate) => {
      const source = nodes.find((node) => node.id === candidate.source);
      const target = nodes.find((node) => node.id === candidate.target);
      if (!source || !target) return false;
      const sourceLabel = nodeLabel(source);
      const targetLabel = nodeLabel(target);
      return (
        issue.includes(`${sourceLabel} → ${targetLabel}`) ||
        (issue.includes('连线') && issue.includes(sourceLabel) && issue.includes(targetLabel))
      );
    });
    if (edge) return { kind: 'edge', id: edge.id };

    const node =
      nodes.find((candidate) => issue.includes(nodeLabel(candidate))) ??
      (issue.includes('开始节点')
        ? nodes.find((candidate) => candidate.data.nodeType === 'start')
        : undefined) ??
      (issue.includes('结束节点')
        ? nodes.find((candidate) => candidate.data.nodeType === 'end')
        : undefined);
    return node ? { kind: 'node', id: node.id } : null;
  };

  const locatePublishError = (issue: string) => {
    const target = getPublishErrorTarget(issue);
    if (!target) return;
    if (target.kind === 'edge') {
      setSelectedNodeId(null);
      setSelectedEdgeId(target.id);
    } else {
      setSelectedEdgeId(null);
      setSelectedNodeId(target.id);
    }
    setFocusTarget({ ...target, requestId: ++focusRequestId.current });
  };

  return (
    <ReactFlowProvider>
      <div className="app">
        <header className="app-header">
          <span className="app-title">流程设计器</span>
          <div className="app-actions">
            {saveMsg && (
              <span
                className="save-msg"
                style={{
                  color:
                    saveMsg.startsWith('保存成功') || saveMsg.startsWith('已发布')
                      ? '#389e0d'
                      : '#d4380d',
                  fontSize: 12,
                  marginRight: 8,
                }}
              >
                {saveMsg}
              </span>
            )}
            <button onClick={() => setMetaOpen(true)} title="编辑流程 id / 名称 / 版本">
              流程信息
            </button>
            <button onClick={() => setProgressOpen(true)}>流程进度</button>
            <button onClick={loadExample} title="载入设备借用审批示例">
              载入示例
            </button>
            <button
              onClick={() => setDebugOpen(true)}
              title="调后端真实引擎单步执行，可换身份看令牌与变量"
            >
              单步调试
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              title="导入之前导出的 FlowDSL 文件"
            >
              导入 DSL
            </button>
            <button
              onClick={saveDSL}
              disabled={saving}
              title={`POST ${apiBase}/api/flow-definitions`}
            >
              {saving ? '保存中…' : '保存到后端'}
            </button>
            <button disabled={saving} onClick={openRemote}>
              打开服务端草稿
            </button>
            <button onClick={() => formInput.current?.click()}>
              {boundForm?.name ?? '绑定表单'}
            </button>
            <button
              disabled={saving}
              onClick={openPublishCheck}
              title="发布前检查：阻断项全部通过才允许发布"
            >
              发布
            </button>
            <button className="primary" onClick={exportDSL}>
              导出 DSL
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
              e.target.value = '';
            }}
          />
          <input
            ref={formInput}
            type="file"
            hidden
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const form = JSON.parse(await file.text());
                if (
                  !form?.name ||
                  !Array.isArray(form.fields) ||
                  !form.fields.length ||
                  !form.fields.every((f: FormField) => f?.name && f.label)
                )
                  throw new Error('请选择表单设计器导出的 JSON');
                setBoundForm(form);
                setPublishedFormId(undefined);
              } catch (error) {
                setSaveMsg(describeError(error));
              }
            }}
          />
        </header>
        {restoredAt && (
          <div className="draft-banner">
            <span>已恢复上次草稿编辑（{new Date(restoredAt).toLocaleString()}）</span>
            <button onClick={resetToBlank}>清空草稿</button>
          </div>
        )}
        <div className="app-body">
          <NodePanel />
          <FlowCanvas
            nodes={nodes}
            edges={edges}
            selectedNodeId={activeNodeId}
            selectedEdgeId={activeEdgeId}
            focusTarget={focusTarget}
            onSelectNode={setSelectedNodeId}
            onSelectEdge={setSelectedEdgeId}
            setNodes={setNodes}
            setEdges={setEdges}
          />
          {selectedNode && (
            <NodeConfigPanel
              key={selectedNode.id}
              node={selectedNode}
              nodes={nodes}
              edges={edges}
              onChange={updateNodeData}
              onClose={() => setSelectedNodeId(null)}
            />
          )}
          {selectedEdge && edgeSource && edgeTarget && (
            <EdgeConfigPanel
              key={selectedEdge.id}
              edge={selectedEdge}
              sourceNode={edgeSource}
              targetNode={edgeTarget}
              priority={edgePriority}
              total={gatewayOuts.length}
              onChange={updateEdgeData}
              onDelete={deleteEdge}
              onClose={() => setSelectedEdgeId(null)}
            />
          )}
          <JsonPanel dsl={dsl} errors={errors} onApply={applySource} />
        </div>
        {progressOpen && (
          <ProgressModal
            nodes={nodes}
            edges={edges}
            apiBase={apiBase}
            onClose={() => setProgressOpen(false)}
          />
        )}
        {metaOpen && (
          <MetaModal meta={meta} onChange={setMeta} onClose={() => setMetaOpen(false)} />
        )}
        {debugOpen && (
          <DebugModal nodes={nodes} edges={edges} meta={meta} onClose={() => setDebugOpen(false)} />
        )}
        {publishOpen && (
          <PublishModal
            errors={saving ? publishErrors : checkPublish(toFlowDSL(nodes, edges, meta))}
            meta={meta}
            saving={saving}
            onPublish={publish}
            onLocateError={locatePublishError}
            canLocateError={(issue) => getPublishErrorTarget(issue) !== null}
            onClose={() => setPublishOpen(false)}
          />
        )}
      </div>
    </ReactFlowProvider>
  );
}

/** 发布前检查弹窗：阻断项不通过就不允许发布 */
function PublishModal({
  errors,
  meta,
  saving,
  onPublish,
  onLocateError,
  canLocateError,
  onClose,
}: {
  errors: string[];
  meta: FlowMeta;
  saving: boolean;
  onPublish: () => void;
  onLocateError: (issue: string) => void;
  canLocateError: (issue: string) => boolean;
  onClose: () => void;
}) {
  const blocked = errors.length > 0;

  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal"
        style={{ width: 520, padding: '18px 20px', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span className="modal-title">发布前检查</span>
          <button onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <div style={{ fontSize: 13, color: '#555' }}>
          {meta.name}（{meta.id}） 当前 v{meta.version}，发布后版本号将变为 v{meta.version + 1}
        </div>

        {blocked ? (
          <>
            <div style={{ color: '#d4380d', fontSize: 13, fontWeight: 600 }}>
              存在 {errors.length} 个阻断项，无法发布：
            </div>
            <ul className="error-list" style={{ maxHeight: 240, overflow: 'auto' }}>
              {errors.map((issue) => (
                <li key={issue}>
                  {canLocateError(issue) ? (
                    <button
                      type="button"
                      className="validation-error-link"
                      aria-label={`定位错误：${issue}`}
                      onClick={() => {
                        onLocateError(issue);
                        onClose();
                      }}
                    >
                      {issue}（定位）
                    </button>
                  ) : (
                    issue
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div style={{ color: '#389e0d', fontSize: 13, fontWeight: 600 }}>
            基础检查全部通过，可以发布。
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button onClick={onClose}>取消</button>
          <button className="primary" onClick={onPublish} disabled={blocked || saving}>
            {saving ? '发布中…' : '确认发布'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 流程元信息编辑弹窗：id / 名称 / 版本 */
function MetaModal({
  meta,
  onChange,
  onClose,
}: {
  meta: FlowMeta;
  onChange: (m: FlowMeta) => void;
  onClose: () => void;
}) {
  const update = (patch: Partial<FlowMeta>) => onChange({ ...meta, ...patch });

  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal"
        style={{ width: 420, padding: '18px 20px', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span className="modal-title">流程信息</span>
          <button onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#666' }}>流程 ID</span>
          <input
            value={meta.id}
            onChange={(e) => update({ id: e.target.value })}
            placeholder="flow_demo"
            style={{ padding: '6px 10px', border: '1px solid #d9d9d9', borderRadius: 6 }}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#666' }}>流程名称</span>
          <input
            value={meta.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="设备借用审批流程"
            style={{ padding: '6px 10px', border: '1px solid #d9d9d9', borderRadius: 6 }}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: '#666' }}>版本号</span>
          <input
            type="number"
            min={1}
            value={meta.version}
            onChange={(e) => update({ version: Math.max(1, Number(e.target.value) || 1) })}
            style={{ padding: '6px 10px', border: '1px solid #d9d9d9', borderRadius: 6 }}
          />
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
}
