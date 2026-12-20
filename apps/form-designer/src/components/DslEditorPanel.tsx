import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Modal, Button, Alert, Space, message } from 'antd';
import { SyncOutlined, WarningOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { useSelector, useDispatch } from 'react-redux';
import type { RootState } from '../store';
import { setDslText, setDslError, applyDsl, restoreLastValid } from '../store/designerSlice';
import { fieldsToDsl, dslToFields, validateDsl, generateSampleDsl } from '../utils/dsl';

export const DslEditorPanel: React.FC<{ visible: boolean; onClose: () => void }> = ({
  visible,
  onClose,
}) => {
  const dispatch = useDispatch();
  const { fields, dslText, dslError } = useSelector((s: RootState) => s.designer);
  const [localText, setLocalText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const wasVisible = useRef(false);

  // 仅在弹窗打开时从画布同步一次，避免后续 dispatch(dslText) 反过来清掉即时校验错误
  useEffect(() => {
    if (visible && !wasVisible.current) {
      const text = dslText || fieldsToDsl(fields);
      setLocalText(text);
      dispatch(setDslText(text));
      dispatch(setDslError(null));
    }
    wasVisible.current = visible;
  }, [visible, fields, dslText, dispatch]);

  /** 按错误行列把光标定位到源码对应位置 */
  const locateError = useCallback(() => {
    const el = textareaRef.current;
    if (!el || !dslError || dslError.line === undefined) return;
    const lines = localText.split('\n');
    const lineIndex = Math.min(Math.max(dslError.line - 1, 0), lines.length - 1);
    const offset =
      lines.slice(0, lineIndex).reduce((sum, line) => sum + line.length + 1, 0) +
      Math.max((dslError.column ?? 1) - 1, 0);
    el.focus();
    el.setSelectionRange(offset, Math.min(offset + 1, localText.length));
    el.scrollTop = Math.max(0, lineIndex * 18 - 60);
  }, [dslError, localText]);

  const handleTextChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const text = e.target.value;
      setLocalText(text);
      dispatch(setDslText(text));

      // 实时校验
      const result = validateDsl(text);
      if ('error' in result) {
        dispatch(setDslError(result.error));
      } else {
        dispatch(setDslError(null));
      }
    },
    [dispatch],
  );

  const handleApply = useCallback(() => {
    const result = dslToFields(localText);
    if (result.error) {
      dispatch(setDslError(result.error));
      message.error('DSL 校验失败，请修正后再应用');
      return;
    }
    dispatch(applyDsl(result.fields));
    message.success('DSL 已同步到画布');
    onClose();
  }, [localText, dispatch, onClose]);

  const handleRestore = useCallback(() => {
    dispatch(restoreLastValid());
    const restored = fieldsToDsl(fields);
    setLocalText(restored);
    dispatch(setDslText(restored));
    dispatch(setDslError(null));
    message.info('已恢复到最后有效画布');
  }, [fields, dispatch]);

  const handleSyncFromCanvas = useCallback(() => {
    const text = fieldsToDsl(fields);
    setLocalText(text);
    dispatch(setDslText(text));
    dispatch(setDslError(null));
    message.success('已从画布同步最新 DSL');
  }, [fields, dispatch]);

  const handleLoadSample = useCallback(() => {
    const sample = generateSampleDsl();
    setLocalText(sample);
    dispatch(setDslText(sample));
    dispatch(setDslError(null));
  }, [dispatch]);

  return (
    <Modal
      title="表单 DSL 源码编辑"
      open={visible}
      onCancel={onClose}
      width={720}
      footer={[
        <Button key="restore" onClick={handleRestore} disabled={!fields.length}>
          恢复有效画布
        </Button>,
        <Button key="sync" icon={<SyncOutlined />} onClick={handleSyncFromCanvas}>
          从画布同步
        </Button>,
        <Button key="sample" onClick={handleLoadSample}>
          加载示例
        </Button>,
        <Button
          key="apply"
          type="primary"
          onClick={handleApply}
          disabled={!!dslError}
          icon={dslError ? <WarningOutlined /> : <CheckCircleOutlined />}
        >
          应用到画布
        </Button>,
      ]}
    >
      {dslError && (
        <div
          onClick={dslError.line !== undefined ? locateError : undefined}
          style={{ cursor: dslError.line !== undefined ? 'pointer' : 'default', marginBottom: 12 }}
          title={dslError.line !== undefined ? '点击定位到出错位置' : undefined}
        >
          <Alert
            type="error"
            showIcon
            message={
              <Space direction="vertical" size={0}>
                <span>
                  {dslError.path && <code>{dslError.path}</code>}
                  {dslError.line !== undefined && (
                    <span>
                      {' '}
                      (行 {dslError.line}
                      {dslError.column !== undefined ? `, 列 ${dslError.column}` : ''})
                    </span>
                  )}
                </span>
                <span>{dslError.reason}</span>
                {dslError.suggestion && (
                  <span style={{ color: '#666' }}>建议: {dslError.suggestion}</span>
                )}
                {dslError.line !== undefined && (
                  <span style={{ color: '#1677ff' }}>点击此处定位到第 {dslError.line} 行</span>
                )}
              </Space>
            }
          />
        </div>
      )}

      <textarea
        ref={textareaRef}
        value={localText}
        onChange={handleTextChange}
        style={{
          width: '100%',
          height: 400,
          fontFamily: 'monospace',
          fontSize: 13,
          padding: 12,
          border: dslError ? '1px solid #ff4d4f' : '1px solid #d9d9d9',
          borderRadius: 4,
          resize: 'vertical',
        }}
        spellCheck={false}
        placeholder='输入 JSON 格式 DSL，例如: { "fields": [...] }'
      />

      <div style={{ marginTop: 8, color: '#999', fontSize: 12 }}>
        支持字段: id, type, name, label, props, required, defaultValue, minLength, maxLength,
        pattern, min, max, computed, rules, children
      </div>
    </Modal>
  );
};
