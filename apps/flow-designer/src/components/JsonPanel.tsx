import { useState } from 'react';
import { downloadJSON, type FlowDSL } from '../dsl';

interface Props {
  dsl: FlowDSL | null;
  errors: string[];
}

/** 右侧面板：展示导出的 DSL JSON 与校验结果 */
export default function JsonPanel({ dsl, errors }: Props) {
  const [copied, setCopied] = useState(false);
  if (!dsl) return null;

  const json = JSON.stringify(dsl, null, 2);
  const valid = errors.length === 0;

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

      <pre className="json-view">{json}</pre>

      <div className="json-panel-actions">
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
      </div>
    </aside>
  );
}
