import { useState } from 'react';
import { downloadJSON, type FlowDSL } from '../dsl';

interface Props {
  dsl: FlowDSL | null;
  errors: string[];
  /** 把源码应用到画布；返回是否成功与提示文案 */
  onApply?: (text: string) => { ok: boolean; message: string };
}

/**
 * 右侧面板：流程 DSL 的查看 / 源码编辑 / 校验结果。
 * 源码编辑与画布双向同步：画布改动后点「编辑源码」拿到最新 JSON，
 * 改完点「应用到画布」回写（解析失败时保留原画布，只提示错误）。
 */
export default function JsonPanel({ dsl, errors, onApply }: Props) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [source, setSource] = useState('');
  const [applyMsg, setApplyMsg] = useState('');

  if (!dsl) return null;

  const json = JSON.stringify(dsl, null, 2);
  const valid = errors.length === 0;

  const startEdit = () => {
    setSource(json);
    setApplyMsg('');
    setEditing(true);
  };

  const apply = () => {
    if (!onApply) return;
    const result = onApply(source);
    setApplyMsg(result.message);
    if (result.ok) setEditing(false);
  };

  return (
    <aside className="json-panel">
      <div className="json-panel-header">
        <span>流程 DSL</span>
        <span className={valid ? 'badge ok' : 'badge err'}>
          {valid ? '校验通过' : `${errors.length} 个问题`}
        </span>
      </div>

      {!valid && (
        <ul className="error-list">
          {errors.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      {editing ? (
        <>
          <textarea
            className="json-source-editor"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            spellCheck={false}
          />
          {applyMsg && <div className="json-apply-msg">{applyMsg}</div>}
        </>
      ) : (
        <pre className="json-view">{json}</pre>
      )}

      <div className="json-panel-actions">
        {editing ? (
          <>
            <button className="primary" onClick={apply}>
              应用到画布
            </button>
            <button onClick={() => setEditing(false)}>取消</button>
          </>
        ) : (
          <>
            <button
              onClick={() => {
                navigator.clipboard.writeText(json);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? '已复制' : '复制 JSON'}
            </button>
            <button onClick={() => downloadJSON(dsl, errors)}>下载 .json</button>
            {onApply && <button onClick={startEdit}>编辑源码</button>}
          </>
        )}
      </div>
    </aside>
  );
}
